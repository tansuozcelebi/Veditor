import { useEffect, useState } from 'react';
import { keptProjects, onKeptChange, type KeptProject } from '../engine/autosave';

/** The projects on the shelf, newest first. */
export function useKeptProjects(): KeptProject[] {
  const [list, setList] = useState<KeptProject[]>([]);
  useEffect(() => {
    let alive = true;
    const read = () => void keptProjects().then((l) => { if (alive) setList(l); });
    read();
    const off = onKeptChange(read);
    return () => { alive = false; off(); };
  }, []);
  return list;
}
