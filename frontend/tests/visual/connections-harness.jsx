import React from 'react';
import { createRoot } from 'react-dom/client';
import { ThemeProvider } from '../../src/context/ThemeContext';
import SettingsModal from '../../src/components/SettingsModal';
import '../../src/index.css';
createRoot(document.getElementById('root')).render(<ThemeProvider><SettingsModal isOpen initialTab="connections" currentUser={{name:'Layout QA'}} onClose={()=>{}} onOpenConnections={()=>{}} /></ThemeProvider>);
