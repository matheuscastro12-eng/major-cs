import { useState } from 'react';
import { loadUTState } from '../fm/ultimateTeam';
import { UltimateTeamHub, type UTTab } from './UltimateTeamHub';

interface Props {
  initialTab?: UTTab;
  onBackHome: () => void;
}

/** Dono do estado do UT: o hub salva a cada mudança, esta tela só carrega. */
export function UltimateTeamScreen({ initialTab, onBackHome }: Props) {
  const [state, setState] = useState(loadUTState);
  return <UltimateTeamHub state={state} onChange={setState} onBackHome={onBackHome} initialTab={initialTab} />;
}
