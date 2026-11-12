import React from 'react';
import { Film, Image as ImageIcon } from 'lucide-react';
import './mediaStudio.css';
export default function StudioHeader({kind}) {
  const video=kind==='video'; const Icon=video?Film:ImageIcon;
  return <header className="studio-hero"><div><p className="studio-eyebrow">SMARAN / CREATIVE WORKSPACE</p><h1><Icon size={29}/>{video?'Video':'Image'} studio</h1><p className="studio-hero-description">{video?'Shape a scene. Set the pace. Bring your story to life.':'From a first idea to a frame worth keeping.'} Your finished creations stay together in your library.</p></div><p className="studio-hero-mark"><i/> CREATE · REFINE · COLLECT</p></header>;
}
