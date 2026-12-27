# Zone (A/M/B) por callout do CS2, por mapa. Callouts nao listados caem no vizinho geometrico mais proximo.
ZONES = {
 'de_mirage': {'A':'BombsiteA PalaceInterior PalaceAlley Scaffolding TRamp Stairs Jungle Connector CTSpawn House Balcony','M':'Middle TopofMid Catwalk SnipersNest Ladder Underpass SideAlley TSpawn','B':'BombsiteB Apartments Truck Shop BackAlley'},
 'de_inferno': {'A':'BombsiteA Pit Library Arch Balcony Graveyard Quad TopofMid','M':'Middle SecondMid Bridge Deck Upstairs Apartments TSpawn LowerMid Kitchen Underpass TRamp BackAlley','B':'BombsiteB Banana Ruins CTSpawn'},
 'de_dust2': {'A':'BombsiteA LongA LongDoors ARamp UnderA ExtendedA Pit Side OutsideLong ShortStairs','M':'Middle TopofMid MidDoors Catwalk TSpawn CTSpawn TRamp','B':'BombsiteB UpperTunnel LowerTunnel TunnelStairs OutsideTunnel BDoors Hole'},
 'de_ancient': {'A':'BombsiteA MainHall SideHall House Outside CTSpawn','M':'Middle TopofMid TSpawn Water Tunnel Ruins TSideUpper','B':'BombsiteB Ramp Alley SideEntrance TSideLower'},
 'de_anubis': {'A':'BombsiteA Main Fountain Walkway Heaven Tunnel TunnelStairs CTSpawn CTSideUpper','M':'Middle MidDoors Bridge TSpawn Street TStairs Canal TSideUpper Water Ruins','B':'BombsiteB OutsideLong BackofB Alley Connector PalaceInterior Bricks LowerTunnel SnipersNest'},
 'de_nuke': {'A':'BombsiteA Heaven Hell Hut HutRoof Rafters Mini LockerRoom Observation Roof Lobby Squeaky Vending Trophy Control Crane Catwalk','M':'Outside Secret Garage Silo TSpawn Vents','B':'BombsiteB Ramp Tunnels Decon Admin CTSpawn'},
 'de_train': {'A':'BombsiteA Ivy Tunnels ElectricalBox Dumpster Alley TMain TStairs TSpawn TSideUpper LongDog','M':'Connector CTSpawn','B':'BombsiteB Entrance BackofB'},
 'de_overpass': {'A':'BombsiteA BackofA Lobby Stairs StorageRoom SnipersNest UnderA Connector Restroom UpperPark','M':'Canal Bridge Construction Pipe Walkway Water Tunnels TSpawn TStairs Alley Fountain Playground','B':'BombsiteB LowerPark'},
}
ZONE_OF = {m:{p:z for z,ps in d.items() for p in ps.split()} for m,d in ZONES.items()}
