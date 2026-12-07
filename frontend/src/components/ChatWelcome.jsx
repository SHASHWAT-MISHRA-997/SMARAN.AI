import React, { useState } from 'react';
import {
  ArrowUpRight, FileText, Film, GitBranch, Globe, LayoutGrid,
  ListChecks, Plus, Sparkles, Terminal, Unplug,
} from 'lucide-react';
import TypewriterText from './TypewriterText';

const CHAT_PROMPTS = [
  'Summarize a 40-page PDF and highlight the action items',
  'Search the web with verified sources on...',
  'Create an executive slide deck with charts',
  'Explain this concept in simple Hindi & English',
];

const CODE_PROMPTS = [
  'Trace the request lifecycle across backend and frontend',
  'Write unit tests covering edge cases and regressions',
  'Refactor this module cleanly without breaking the API',
  'Review my current diff and point out subtle bugs',
];

const CODE_ACTIONS = [
  { label: 'Explore the project', detail: 'Understand the files and how they fit together.', icon: GitBranch, prompt: 'Inspect this workspace and explain its structure, entry points, and how to run it.' },
  { label: 'Build a feature', detail: 'Draft requirements and implement the change.', icon: Plus, prompt: 'Help me implement this feature: ' },
  { label: 'Write tests', detail: 'Cover expected behavior and edge cases.', icon: ListChecks, prompt: 'Review the existing tests and add coverage for this behavior: ' },
  { label: 'Review changes', detail: 'Find mistakes and regressions in the current diff.', icon: FileText, prompt: 'Review the current changes for correctness, regressions, and missing tests. Explain your findings before making edits.' },
];

export default function ChatWelcome({ code, workspace, onPrompt, onResearch, onNavigate, onConnect }) {
  const promptChoices = code ? CODE_PROMPTS : CHAT_PROMPTS;
  const [activeTypePrompt, setActiveTypePrompt] = useState(promptChoices[0]);
  const actions = code ? CODE_ACTIONS.map(action => ({
    ...action, run: () => onPrompt(action.prompt),
  })) : [
    { label: 'Research the web', detail: 'Explore a topic with current sources.', icon: Globe, run: onResearch },
    { label: 'Create documents', detail: 'Work on slides, spreadsheets, and docs.', icon: FileText, run: () => onNavigate?.('pages') },
    { label: 'Make a video', detail: 'Start from a prompt or a photo.', icon: Film, run: () => onNavigate?.('videos') },
    { label: 'Browse agents', detail: 'Find the right studio for your task.', icon: LayoutGrid, run: () => onNavigate?.('agents') },
  ];

  return (
    <section className="smaran-welcome mx-auto flex min-h-full w-full max-w-3xl flex-col justify-center py-5 sm:py-8" aria-label={code ? 'Code workspace' : 'Chat workspace'}>
      <header className="smaran-welcome-header relative mb-4 overflow-hidden rounded-[26px] border px-5 py-6 text-left sm:mb-5 sm:px-8 sm:py-8">
        <div className="relative flex items-center gap-3">
          {code
            ? <div className="flex h-11 w-11 items-center justify-center rounded-xl border border-emerald-500/25 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"><Terminal size={21} /></div>
            : <img className="h-11 w-11 rounded-xl object-contain" src={`${import.meta.env.BASE_URL}smaran-logo.png`} alt="" />}
          <span className="font-semibold text-zinc-700 dark:text-zinc-200">{code ? 'SMARAN Code' : 'SMARAN.AI'}</span>
        </div>
        <h1 className="relative mt-5 max-w-xl text-[clamp(1.65rem,4.8vw,2.6rem)] leading-[1.08] font-semibold tracking-tight text-zinc-950 dark:text-white">
          {code ? 'What are we building?' : 'What would you like to do?'}
        </h1>
        <p className="relative mt-2.5 max-w-lg break-words text-sm leading-relaxed text-zinc-600 dark:text-zinc-300">
          {code ? (workspace ? `Working in ${workspace}` : 'Choose a workspace folder to work with your project files.') : 'Ask a question below or open a workspace to get started.'}
        </p>
        <div className="relative mt-4">
          <button
            type="button"
            onClick={() => onPrompt?.(activeTypePrompt)}
            className="lg-typewriter-pill lg-highlight-pill inline-flex max-w-full items-center gap-2 rounded-full px-3.5 py-1.5 text-left text-xs font-semibold text-indigo-900 dark:text-indigo-100 cursor-pointer"
          >
            <Sparkles size={13} className="shrink-0 text-indigo-600 dark:text-indigo-300" aria-hidden="true" />
            <span className="truncate">
              <TypewriterText
                key={code ? 'code' : 'chat'}
                phrases={promptChoices}
                onPhraseChange={setActiveTypePrompt}
              />
            </span>
            <ArrowUpRight size={13} className="shrink-0 text-indigo-600 dark:text-indigo-300" aria-hidden="true" />
          </button>
        </div>
      </header>

      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 sm:gap-3">
        {actions.map(({ label, detail, icon: Icon, run }) => (
          <button key={label} type="button" onClick={run}
            className="smaran-welcome-action group flex min-w-0 items-center gap-3 rounded-2xl border px-3 py-3 text-left sm:px-4">
            <span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${code ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300' : 'bg-indigo-500/10 text-indigo-700 dark:text-indigo-300'}`}>
              <Icon size={17} strokeWidth={1.7} />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block text-sm font-semibold text-zinc-900 dark:text-white">{label}</span>
              <span className="mt-0.5 block text-xs leading-snug text-zinc-600 dark:text-zinc-400">{detail}</span>
            </span>
            <ArrowUpRight size={14} className="shrink-0 text-zinc-600 dark:text-zinc-400 group-hover:text-indigo-500" aria-hidden="true" />
          </button>
        ))}
      </div>

      {!code && <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1 px-1 text-xs text-zinc-600 dark:text-zinc-300">
        <button type="button" onClick={onConnect} className="inline-flex min-h-10 items-center gap-2 rounded-md px-2 hover:text-indigo-600 dark:hover:text-indigo-300"><Unplug size={15} /> Connect apps</button>
      </div>}
    </section>
  );
}
