"""Mede o rosto de cada recorte de public/players e o pescoço de quem empresta a camisa (LENDER, em jersey.ts).
Uso, sempre que entrar foto nova ou mudar quem empresta (Python 3.12, sem rede depois de instalar):
  pip install mediapipe==0.10.21 pillow && python scripts/measure-portraits.py
Saída: src/v3/data/portraitFit.json. Foto que não está ali não entra em montagem: aparece inteira.
  faces: { começo do nome do arquivo: "largura altura olhos cor cabelo-comprido x y x y..." }, 11 pontos do queixo, de orelha a orelha, em pixels da foto
  necks: { começo do nome do arquivo: "cor x y x y..." }, contorno da pele do queixo à gola"""
import glob, json, os, re
import cv2, mediapipe as mp, numpy as np
from PIL import Image

FOLDER, OUT = "public/players/", "src/v3/data/portraitFit.json"
WHOLE = ("liq-", "cc-", "csm-")  # foto com fundo ou busto pronto: nunca é recortada
SIDE = [127, 234, 93, 132, 58, 172, 136, 150, 149, 176, 148]
JAW = SIDE + [152, 377, 400, 378, 379, 365, 397, 288, 361, 323, 454, 356]
KEEP = [2, 4, 5, 7, 9, 11, 13, 15, 17, 18, 20]
key = lambda file: file[:-5][:13]
mesh = mp.solutions.face_mesh.FaceMesh(static_image_mode=True, refine_landmarks=True, max_num_faces=1, min_detection_confidence=0.3)
flat = lambda points: " ".join(str(round(float(v))) for p in points for v in p)
hexed = lambda lab: "%02x%02x%02x" % tuple(cv2.cvtColor(np.uint8([[lab]]), cv2.COLOR_LAB2RGB)[0, 0])


def landmarks(rgba):
    h, w = rgba.shape[:2]
    alpha = rgba[..., 3:] / 255
    flat = (rgba[..., :3] * alpha + 128 * (1 - alpha)).astype(np.uint8)
    for x0, y0, x1, y1 in [(0, 0, w, h), (0, 0, w, int(h * 0.6)), (int(w * 0.2), 0, int(w * 0.8), int(h * 0.5)), (int(w * 0.25), 0, int(w * 0.75), int(h * 0.75))]:
        cut = flat[y0:y1, x0:x1].copy()
        k = max(1, 640 / max(cut.shape[:2]))
        found = mesh.process(cv2.resize(cut, None, fx=k, fy=k)).multi_face_landmarks
        if found:
            return np.array([[p.x * (x1 - x0) + x0, p.y * (y1 - y0) + y0] for p in found[0].landmark])


def measure(rgba):
    points = landmarks(rgba)
    if points is None:
        return None
    jaw, eyes = points[JAW], points[[468, 473]].mean(0)
    chin = jaw[jaw[:, 1].argmax()]
    tall = chin[1] - eyes[1]
    lab = cv2.cvtColor(rgba[..., :3], cv2.COLOR_RGB2LAB).astype(float)
    face = np.zeros(rgba.shape[:2], np.uint8)
    cv2.fillPoly(face, [jaw[3:-4].astype(np.int32)], 1)
    # Bochecha e nariz, sem barba: dos olhos ao meio do rosto. A metade mais clara deixa armação de óculos e sombra de fora.
    line = np.arange(len(face))[:, None]
    cheek = lab[(face > 0) & (line > eyes[1] + tall * 0.2) & (line < eyes[1] + tall * 0.52)]
    if len(cheek) < 40:  # rosto muito virado ou de queixo alto
        cheek = lab[(face > 0) & (line > eyes[1])] if (face > 0).any() else lab[rgba[..., 3] > 200]
    skin = np.median(cheek[cheek[:, 0] >= np.percentile(cheek[:, 0], 35)], 0)
    # Cabelo comprido: na altura do queixo ainda há foto bem para fora da mandíbula, dos dois lados ou de um.
    angle, y = jaw[[4, 18]], int((jaw[[4, 18], 1].mean() + chin[1]) / 2)
    wide = angle[1, 0] - angle[0, 0]
    solid = np.flatnonzero(rgba[y, :, 3] > 128)
    long = bool(len(solid)) and max(angle[0, 0] - solid[0], solid[-1] - angle[1, 0]) > wide * 0.1
    return dict(jaw=jaw, eyes=eyes, chin=chin, tall=tall, wide=np.linalg.norm(jaw[1] - jaw[-4]), lab=lab, face=face, skin=skin, long=long)


def neck(rgba, m):
    h, w = rgba.shape[:2]
    yy, xx = np.mgrid[:h, :w]
    (cx, cy), tall, wide = m["chin"], m["tall"], m["wide"]
    far = np.sqrt((((m["lab"] - m["skin"]) * [0.3, 1.3, 1.3]) ** 2).sum(-1))
    g = np.full((h, w), cv2.GC_PR_BGD, np.uint8)
    g[(yy > cy - tall * 0.1) & (yy < cy + tall * 0.75) & (abs(xx - cx) < wide * 0.42)] = cv2.GC_PR_FGD
    g[(far < 9) & (yy > cy - tall * 0.2) & (yy < cy + tall * 0.45) & (abs(xx - cx) < wide * 0.3)] = cv2.GC_FGD
    g[far > 40] = cv2.GC_BGD
    g[(m["face"] > 0) & (yy < cy - tall * 0.1)] = cv2.GC_FGD
    g[(rgba[..., 3] < 100) | (yy > cy + tall * 1.1) | (abs(xx - cx) > wide * 0.85) & (yy > cy)] = cv2.GC_BGD
    cv2.setRNGSeed(1)
    cv2.grabCut(cv2.cvtColor(rgba[..., :3], cv2.COLOR_RGB2BGR), g, None, np.zeros((1, 65)), np.zeros((1, 65)), 6, cv2.GC_INIT_WITH_MASK)
    s = ((g == 1) | (g == 3)).astype(np.uint8)
    s = cv2.morphologyEx(cv2.morphologyEx(s, cv2.MORPH_CLOSE, np.ones((5, 5))), cv2.MORPH_OPEN, np.ones((5, 5)))
    s[: int(cy - tall * 0.45)] = 0
    labels = cv2.connectedComponents(s)[1]
    s = (labels == labels[int(cy - tall * 0.15), int(cx)]).astype(np.uint8)
    # Lado do pescoço na sombra fica de fora da cor: perto do queixo, vale o contorno fechado.
    ys, xs = np.nonzero(s[: int(cy + tall * 0.3)])
    cv2.fillPoly(s, [cv2.convexHull(np.stack([xs, ys], 1).astype(np.int32))], 1)
    # Acima do queixo só vale a largura do pescoço logo abaixo dele: a orelha e a mandíbula de quem empresta não aparecem.
    below = np.nonzero(s[int(cy + tall * 0.02) : int(cy + tall * 0.12)])[1]
    if len(below):
        s[: int(cy), : below.min()] = s[: int(cy), below.max() + 1 :] = 0
    s[rgba[..., 3] < 60] = 0
    under = m["lab"][(s > 0) & (yy > cy + tall * 0.15)]
    tone = np.median(under, 0) if len(under) > 60 else m["skin"] * [0.88, 1, 1]
    shape = max(cv2.findContours(s, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_NONE)[0], key=cv2.contourArea)
    return f"{hexed(tone)} {flat(cv2.approxPolyDP(shape, 1.4, True)[:, 0])}"


files = [f for f in sorted(os.listdir(FOLDER)) if f.endswith(".webp") and not f.startswith(WHOLE)]
photos = {n.strip().lower(): u.split("/")[-1] for n, u in json.load(open("src/data/bo3-photos.json")).items()}
lenders = [n.lower() for n in re.findall(r':\s*"([^"]+)"', re.search(r"const LENDER.*?= \{(.*?)\n\};", open("src/v3/components/jersey.ts").read(), re.S)[1])]
bodies = {next((f for f in (photos.get(n), f"bo3-{n}.webp", f"drv-{re.sub('[^a-z0-9]', '', n)}.webp") if f in files), n) for n in lenders}
if bodies - set(files):
    raise SystemExit(f"Sem recorte para emprestar a camisa: {bodies - set(files)}")
faces, necks = {}, {}
for file in files:
    rgba = np.array(Image.open(FOLDER + file).convert("RGBA"))
    m = measure(rgba)
    if not m:
        print("Sem rosto:", file)
        continue
    faces[key(file)] = f"{rgba.shape[1]} {rgba.shape[0]} {round(m['eyes'][1])} {hexed(m['skin'])} {int(m['long'])} {flat(m['jaw'][KEEP])}"
    if file in bodies:
        necks[key(file)] = neck(rgba, m)
rows = lambda d: ",\n".join(f'    "{k}": "{v}"' for k, v in d.items())
open(OUT, "w").write(f'{{\n  "faces": {{\n{rows(faces)}\n  }},\n  "necks": {{\n{rows(necks)}\n  }}\n}}\n')
print(f"{len(faces)} rostos e {len(necks)} pescoços em {OUT}")
