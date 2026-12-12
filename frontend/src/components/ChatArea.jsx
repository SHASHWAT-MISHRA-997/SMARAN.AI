import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import katex from 'katex';
import 'katex/dist/katex.min.css';
import { isChatProvider, parseCloudModel } from '../utils/providerKinds';
import { Menu, ChevronDown, ArrowRight, FileText, Check, Copy, ArrowDown, Bot, Sparkles, User, X, Upload, Plus, AtSign, SquareSlash, LayoutDashboard, Globe, Brain, Boxes, Trash2, Eye, Code2, ExternalLink, RefreshCw, Cpu, Zap, Gauge, Timer, Mic, Volume2, VolumeX, Smartphone, Laptop, GitBranch, PictureInPicture2, Shield, Download, Share2, Shuffle, Wand2, AudioLines, Square, Users } from 'lucide-react';
import { isImageRequest, isVideoRequest, mediaPrompt } from '../utils/mediaRequest';
import { makeImages, makeVideo } from '../utils/phoneMedia';
import { API_BASE, fetchWithAuth } from '../context/AuthContext';
import { fetchLocalSpeech } from '../utils/localSpeech';
import { MOOD_MESSAGES, moodFromReply } from '../utils/petMood';
import { emitPetReply, emitPetState, emitPetTalk } from '../utils/petEvents';
import { trackVoice } from '../utils/lipSync';
import MermaidDiagram from './MermaidDiagram';
import GenerationProgress from './GenerationProgress';
import { PlusMenuPortal, ModelSelectorPortal, ShieldPolicyPortal, ComposerAutocompletePortal, AttachedMentionsBar } from './ComposerPalette';
import { pagesApi } from '../utils/pagesApi';
import {
  applyTriggerSelection,
  buildCompactSummary,
  buildWorkflowPrompt,
  detectComposerTrigger,
  filterComposerActions,
  filterMentionCandidates,
  formatMentionToken,
  loadMentionCandidates,
  parseSlashCommand,
  resolveMentionsForSend,
  workflowRunOptions,
} from '../utils/composerMentionsActions';
import { asList, parseJsonResponse } from '../utils/api';
import { isNativeApp, loadLink, probeHost, queueForSync, rediscoverHost, syncWithHost } from '../utils/hostLink';
import { useDisplayLanguage } from '../utils/i18n';
import { handleIfDeviceCommand, startBackgroundListening, stopBackgroundListening, startWakeListening, setPageListening, setPageSpeaking, takePendingQuery, takePendingWake, onDeviceEvent, moveAppToBack } from '../utils/deviceControl';
import { heySmaranOn, setHeySmaran, WAKE_GREETING } from '../utils/wakeSetting';
import { setSpeaking } from '../utils/speakingState';
import { startCompanionInbox, COMMAND_EVENT, commandText, safeUrl, notify } from '../utils/companionInbox';
import { detectCreateRequest, handOffToStudio } from '../utils/studioHandoff';
import { speechSegments, dominantLanguage } from '../utils/speechSegments';
import { voicePersonaRule } from '../utils/voicePersona';
import { languageRule, CODE_OUTPUT_RULE, SILENT_RULES, NO_HANDS_RULE } from '../utils/replyRules';
import ShareConversation from './ShareConversation';
import ChatAppsConnectModal from './ChatAppsConnectModal';
import { isPhone, micIsBlockedByOrigin, MIC_BLOCKED_REASON } from '../utils/device';
import { useBackClose } from '../utils/backStack';
import { parseCodeFence } from '../utils/codeFence';
import { mediaIsRemote, useAuthedSrc } from '../utils/authedSrc';
import { saveMediaFile } from '../utils/saveMedia';
import { saveBlob, shareBlob } from '../utils/saveFile';

/* How often dictation reads back what has been said so far.
 *
 * 1200ms is a compromise with two hard edges. Faster than about a second and
 * the machine spends its whole time decoding the same audio again, and the
 * readings fall behind anyway. Slower than about two and the text visibly
 * lags the voice, which is the complaint this exists to answer. */
const LIVE_DICTATION_MS = 1200;
import * as standalone from '../utils/standalone';
import { cleanDictation } from '../utils/dictationClean';
import * as localChat from '../utils/localChat';
import * as nativeSpeech from '../utils/nativeSpeech';
import { speakableText } from '../utils/speakableText';

/* Web search has one switch. How deep to dig and where to look (news,
   papers, forums) are chosen from the question by answer_engine.choose():
   three controls for one job confused people, and the defaults were rarely
   changed to suit the question anyway. */

/* True in the packaged phone app with no computer linked: there is no backend
   at the app's own origin, so anything under /api comes back as the app's own
   HTML page. Module scope, because the message rows are their own components
   and need to know too. */
const noBackend = () => isNativeApp() && !loadLink()?.url;

/* Text to be read aloud, cut at sentence ends: a short first piece so the
   voice starts at once, then pieces of up to ~300 characters. */
const speechChunks = (text) => {
  const sentences = String(text || '').split(/(?<=[.!?।])\s+/).map((x) => x.trim()).filter(Boolean);
  const pieces = [];
  let current = '';
  for (const sentence of sentences) {
    const limit = pieces.length === 0 ? 160 : 300;
    if (current && (current + ' ' + sentence).length > limit) {
      pieces.push(current);
      current = sentence;
    } else {
      current = current ? `${current} ${sentence}` : sentence;
    }
  }
  if (current) pieces.push(current);
  return pieces.length ? pieces : [String(text || '')];
};
const PROVIDER_LABEL = Object.fromEntries(standalone.PROVIDERS.map((p) => [p.id, p.label]));
import ArtifactRenderer from './ArtifactRenderer';
import ChatAppCard, { APP_MARKER, appMarker } from './ChatAppCard';
import ModelCompareModal from './ModelCompareModal';
import HackerVoiceAssistant from './HackerVoiceAssistant';
import ChatWelcome from './ChatWelcome';
import CodeBrowserDrawer from './CodeBrowserDrawer';

import { WakeWordListener, WAKE_PHRASE_DEFAULT, wakeRest } from '../utils/wakeWord';
import { startPcWake } from '../utils/pcWake';
import { detectClientDevice, isDesktopApp } from './RightPanel';
import { Maya3DCanvas } from './CodePreviewVisualizer';
import AgentSteps from './AgentSteps';
import { applyAgentEvent } from '../utils/agentEvents.js';
import { chosenVoice, continuousDictation, openMicrophone } from '../utils/voiceSettings.js';
import { haptic } from '../utils/haptics';
import { applyResearchEvent, isResearchEvent } from '../utils/researchEvents';
import { SELF_FACTS, asksAboutMaker, makerAnswer } from '../utils/selfFacts.js';
import { correctNames, vocabulary } from '../utils/voiceVocab.js';
import { needsWeb, phoneWebFacts, voiceFactsRule } from '../utils/voiceGrounding.js';

/** Names to spell right in dictation: SMARAN's and the person's saved ones. */
const dictationWords = () => { try { return vocabulary(JSON.parse(localStorage.getItem('sm_local_facts') || '[]')); } catch { return vocabulary(); } };
import { useTheme } from '../context/ThemeContext';
import { computerTaskMessage, computerTaskSpoken, readComputerRun } from '../utils/computerTask.js';
import { setVisionStage } from '../utils/visionProgress.js';
import { pickRunStats } from '../utils/runStats.js';

const finite = (value) => typeof value === "number" && Number.isFinite(value);

const safeToFixed = (value, digits = 0) => {
  if (!finite(value)) return null;
  try { return value.toFixed(digits); } catch { return null; }
};

const LANGUAGES = [
  { code: 'en', name: 'English', native: 'English', flag: '🇬🇧' },
  { code: 'hi', name: 'Hindi', native: 'हिंदी', flag: '🇮🇳' },
  { code: 'gu', name: 'Gujarati', native: 'ગુજરાતી', flag: '🇮🇳' },
  { code: 'pa', name: 'Punjabi', native: 'ਪੰਜਾਬੀ', flag: '🇮🇳' },
  { code: 'mr', name: 'Marathi', native: 'मराठी', flag: '🇮🇳' },
  { code: 'bn', name: 'Bengali', native: 'বাংলা', flag: '🇮🇳' },
  { code: 'ta', name: 'Tamil', native: 'தமிழ்', flag: '🇮🇳' },
  { code: 'te', name: 'Telugu', native: 'తెలుగు', flag: '🇮🇳' },
  { code: 'ml', name: 'Malayalam', native: 'മലയാളം', flag: '🇮🇳' },
  { code: 'kn', name: 'Kannada', native: 'ಕನ್ನಡ', flag: '🇮🇳' },
];

const isChartSpec = (value) => (
  value &&
  typeof value === 'object' &&
  ['bar', 'line', 'pie'].includes(String(value.type || '').toLowerCase()) &&
  Array.isArray(value.labels) &&
  Array.isArray(value.datasets) &&
  value.datasets.every((dataset) => dataset && typeof dataset.label === 'string' && Array.isArray(dataset.data))
);

const parseChartSpec = (value) => {
  const tryParse = (str) => {
    try {
      const parsed = JSON.parse(str);
      return isChartSpec(parsed) ? parsed : null;
    } catch  {
      return null;
    }
  };

  const cleanVal = value.trim();
  let res = tryParse(cleanVal);
  if (res) return res;

  // Attempt repairs for local models occasionally outputting ellipses/LaTeX
  try {
    // 1. Escape lone backslashes
    let repaired = cleanVal.replace(/\\(?!["\\/bfnrtu])/g, '\\\\');

    // 2. Clear out array ellipses: remove trailing ellipses like ", ..." or ",..."
    repaired = repaired.replace(/,\s*\.\.\.\s*(?=\])/g, '');
    repaired = repaired.replace(/(?<=\[)\s*\.\.\.\s*,\s*/g, '');
    // Also remove mid-array ellipses like ", ..., " or ",...,"
    repaired = repaired.replace(/,\s*\.\.\.\s*,\s*/g, ',');

    res = tryParse(repaired);
    if (res) return res;

    // Fallback: replace any unquoted ... with null/empty tokens so JSON parsing is valid
    repaired = cleanVal.replace(/(?<!")\.\.\.(?!")/g, 'null');
    repaired = repaired.replace(/,\s*,\s*/g, ','); // merge double commas if any
    return tryParse(repaired);
  } catch  {
    return null;
  }
};

// Never expose Markdown control characters to employees when a model produces
// an incomplete marker such as "**Heading".

//  Think / Reasoning Block 
// Renders the AI's chain-of-thought in a collapsible glassmorphism panel.
const cleanPlainText = (value) => {
  const text = String(value || '');
  return text.replace(/\*\*/g, '').replace(/__/g, '');
};

const ThinkBlock = ({ content }) => {
  const [open, setOpen] = React.useState(false);
  if (!content || !content.trim()) return null;
  return (
    <div className="mb-3 rounded-2xl border border-indigo-300/30 dark:border-indigo-700/30 bg-indigo-50/60 dark:bg-indigo-950/20 backdrop-blur-sm overflow-hidden shadow-sm">
      <button
        onClick={() => setOpen((v) => !v)}
        className="w-full flex items-center gap-2.5 px-4 py-2.5 text-left cursor-pointer select-none group"
      >
        {/* Animated spinner dot when not expanded */}
        <span className={`flex h-2 w-2 shrink-0 rounded-full ${open ? 'bg-indigo-400' : 'bg-indigo-400 animate-pulse'}`} />
        <span className="text-[11px] font-black text-indigo-700 dark:text-indigo-300 uppercase tracking-wider flex-1">
          {open ? 'Hide Reasoning' : 'Model\'s Reasoning (click to expand)'}
        </span>
        <svg
          xmlns="http://www.w3.org/2000/svg"
          width="14" height="14"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2.5"
          strokeLinecap="round"
          strokeLinejoin="round"
          className={`text-indigo-500 dark:text-indigo-400 transition-transform duration-200 ${open ? 'rotate-180' : ''}`}
        >
          <polyline points="6 9 12 15 18 9" />
        </svg>
      </button>
      {open && (
        <div className="px-4 pb-4 border-t border-indigo-200/30 dark:border-indigo-800/30">
          <pre className="mt-3 font-mono text-[11px] leading-relaxed text-indigo-800 dark:text-indigo-300 whitespace-pre-wrap break-words">
            {content.trim()}
          </pre>
        </div>
      )}
    </div>
  );
};

const AuthedChatVideo = ({ src, ...rest }) => {
  const videoSrc = useAuthedSrc(src);
  if (!videoSrc) {
    return (
      <div className="w-full aspect-video rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-zinc-900/60 animate-pulse" aria-label="Loading video" />
    );
  }
  return <video {...rest} src={videoSrc} />;
};

const AuthedChatImage = ({ src, alt, href, ...rest }) => {
  const imageSrc = useAuthedSrc(src);
  const resolvedHref = href && mediaIsRemote() ? imageSrc : href;
  const img = imageSrc
    ? <img {...rest} src={imageSrc} alt={alt} />
    : <div className="w-full h-48 rounded-2xl bg-zinc-900/60 animate-pulse" aria-label={alt} />;
  if (!href) return img;
  return (
    <a href={resolvedHref || '#'} target="_blank" rel="noopener noreferrer"
      className="block overflow-hidden rounded-2xl border border-zinc-200 dark:border-zinc-800 shadow-xl">
      {img}
    </a>
  );
};

// Markdown text & charts custom parser
// Also handles <think>...</think> reasoning blocks from CoT models.
const MarkdownText = ({ text }) => {
  if (!text) return null;

  //  Extract <think></think> reasoning blocks 
  // These are streamed by DeepSeek-R1, Nemotron, and other CoT models.
  const thinkMatches = [];
  const thinkRegex = /<think>([\s\S]*?)<\/think>/gi;
  let thinkMatch;
  while ((thinkMatch = thinkRegex.exec(text)) !== null) {
    thinkMatches.push(thinkMatch[1]);
  }
  // Strip out all think blocks so they don't bleed into the main markdown
  // gpt-oss cites as U+3010 n U+3011 (sometimes with a dagger and line range);
  // read as [n] so it becomes a source badge like every other citation.
  const cleanedText = text.replace(/<think>[\s\S]*?<\/think>/gi, '')
    .replace(/【(\d{1,2})(?:†[^】]*)?】/g, '[$1]').trim();
  // Handle partial/open <think> block still streaming (no closing tag yet)
  const hasOpenThink = /<think>/i.test(text) && !/<\/think>/i.test(text);
  const openThinkContent = hasOpenThink
    ? text.substring(text.toLowerCase().lastIndexOf('<think>') + 7)
    : null;

  const parts = cleanedText.split(/```/);

  const thinkElements = thinkMatches.map((t, i) => (
    <ThinkBlock key={`think-${i}`} content={t} />
  ));
  // Render an open/live think block if still streaming
  if (hasOpenThink && openThinkContent) {
    thinkElements.push(<ThinkBlock key="think-live" content={openThinkContent} />);
  }

  const markdownParts = parts.map((part, index) => {

    if (index % 2 === 1) {
      const { language, code, isSource } = parseCodeFence(part);
      const firstLineLower = language.toLowerCase();
      const rawBlockContent = code;

      if (firstLineLower === 'chart') {
        const chartData = parseChartSpec(rawBlockContent);
        if (chartData) {
          return <ArtifactRenderer key={index} data={chartData} />;
        }
      }

      // Check if this code block contains a valid chart specification (with or without language tag)
      const possibleJsonString = (firstLineLower === 'json' || firstLineLower === 'chart')
        ? rawBlockContent
        : part.trim();

      const autoChartData = parseChartSpec(possibleJsonString);
      if (autoChartData) {
        return <ArtifactRenderer key={index} data={autoChartData} />;
      }

      if (!isSource) {
        return <div key={index} className="my-3 whitespace-pre-wrap break-words text-sm leading-relaxed" data-testid="plain-fenced-text">{code}</div>;
      }
      return <CodeBlock key={index} code={code} language={language} />;
    }

    const blockLines = part.split('\n');
    let elements = [];
    let currentTable = null;
    let currentList = null;

    const flushTable = (key) => {
      if (currentTable) {
        elements.push(
          <div key={`table-${key}`} className="overflow-x-auto my-4 border border-zinc-200 dark:border-zinc-800/60 rounded-xl shadow-md">
            <TableTools headers={currentTable.headers} rows={currentTable.rows} />
            <table className="w-full text-left text-xs border-collapse">
              <thead>
                <tr className="bg-zinc-100 dark:bg-zinc-900/80 font-bold border-b border-zinc-200 dark:border-zinc-800 text-zinc-800 dark:text-zinc-300">
                  {currentTable.headers.map((h, i) => (
                    <th key={i} className="px-4 py-2.5 border-r border-zinc-200 dark:border-zinc-850/80 font-bold uppercase tracking-wider">{parseInlineFormatting(h.trim())}</th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-200 dark:divide-zinc-850/60 bg-zinc-50/50 dark:bg-zinc-950/20">
                {currentTable.rows.map((row, ri) => (
                  <tr key={ri} className="hover:bg-zinc-100/50 dark:hover:bg-zinc-900/40 text-zinc-950 dark:text-zinc-300 font-semibold">
                    {row.map((cell, ci) => (
                      <td key={ci} className="px-4 py-2 border-r border-zinc-200 dark:border-zinc-850/80 leading-relaxed">{parseInlineFormatting(cell.trim())}</td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        );
        currentTable = null;
      }
    };

    const flushList = (key) => {
      if (currentList) {
        const ordered = currentList.ordered;
        const Tag = ordered ? 'ol' : 'ul';
        elements.push(
          <Tag key={`list-${key}`} start={ordered ? currentList.start : undefined}
            className={`my-3 space-y-1.5 pl-6 text-[15px] leading-7 text-zinc-800 dark:text-zinc-200 ${ordered ? 'list-decimal marker:font-semibold marker:text-indigo-500' : 'list-disc marker:text-indigo-400'}`}>
            {currentList.map((item, li) => (
              <li key={li} className="pl-1" style={item.depth ? { marginLeft: `${item.depth * 1.1}rem` } : undefined}>{parseInlineFormatting(item.text)}</li>
            ))}
          </Tag>
        );
        currentList = null;
      }
    };

    blockLines.forEach((line, lineIdx) => {
      const trimmed = line.trim();

      /* A generated video, shown as a video.
         The backend finishes a generation by sending a raw
         <video controls src="/api/video/file/…"></video> tag, and nothing here
         ever handled it - this renderer builds elements from markdown and has
         no HTML branch at all. So the reward for waiting out a generation was
         the tag itself, printed as text. Nothing in the frontend referenced
         /api/video/file anywhere, which is how it stayed that way. */
      // An app opened in this conversation (/notes, /tasks, /schedule).
      const appMatch = trimmed.match(APP_MARKER);
      if (appMatch) {
        flushTable(lineIdx);
        flushList(lineIdx);
        elements.push(<ChatAppCard key={`app-${appMatch[2]}`} appId={appMatch[1]} instance={appMatch[2]} />);
        return;
      }

      const videoMatch = trimmed.match(/<video[^>]*\ssrc=["']([^"']+)["'][^>]*>/i);
      if (videoMatch) {
        flushTable(lineIdx);
        flushList(lineIdx);
        const videoSrc = videoMatch[1].startsWith('/') ? `${API_BASE}${videoMatch[1]}` : videoMatch[1];
        const videoName = `${(videoSrc.split('/').pop() || 'smaran-video').split('?')[0]}.mp4`;
        elements.push(
          <figure key={`video-${lineIdx}`} className="my-4 max-w-2xl">
            <AuthedChatVideo
              src={videoSrc}
              controls
              playsInline
              className="w-full rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-black shadow-xl"
            />
            <figcaption className="mt-1.5">
              {/* Chrome hides saving behind an overflow menu and a phone offers
                  nothing at all, so the way to keep it is spelled out. */}
              <a href={videoSrc} download={videoName}
                onClick={(e) => { if (mediaIsRemote()) { e.preventDefault(); saveMediaFile(videoSrc, videoName).catch(() => {}); } }}
                className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-300 px-2.5 py-1 text-[11px] font-bold text-zinc-700 hover:bg-zinc-100 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-800">
                <ArrowDown className="h-3.5 w-3.5" /> Download video
              </a>
            </figcaption>
          </figure>
        );
        return;
      }

      const imageMatch = trimmed.match(/^!\[([^\]]*)\]\(([^)]+)\)$/);
      if (imageMatch) {
        flushTable(lineIdx);
        flushList(lineIdx);
        const imageSrc = imageMatch[2].startsWith('/') ? `${API_BASE}${imageMatch[2]}` : imageMatch[2];
        /* Saving a generated picture took a right-click and "save image as" -
           not obvious, and not available at all on a phone. The download
           attribute also names the file, so it does not arrive in the
           downloads folder as an opaque id. The picture still opens full size
           in a new tab, which is what the wrapping link was for. */
        const imageName = (imageSrc.split('/').pop() || 'smaran-image').split('?')[0];
        elements.push(
          <figure key={`image-${lineIdx}`} className="my-4 max-w-2xl">
            <AuthedChatImage
              src={imageSrc}
              href={imageSrc}
              alt={imageMatch[1] || 'Locally generated image'}
              className="w-full h-auto object-contain bg-zinc-100 dark:bg-zinc-950"
              loading="lazy"
            />
            <figcaption className="mt-1.5">
              <a href={imageSrc} download={imageName}
                onClick={(e) => { if (mediaIsRemote()) { e.preventDefault(); saveMediaFile(imageSrc, imageName).catch(() => {}); } }}
                className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-300 px-2.5 py-1 text-[11px] font-bold text-zinc-700 hover:bg-zinc-100 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-800">
                <ArrowDown className="h-3.5 w-3.5" /> Download image
              </a>
            </figcaption>
          </figure>
        );
        return;
      }

      if (trimmed.startsWith('|')) {
        flushList(lineIdx);
        const cols = trimmed.split('|').filter((_, i, arr) => i > 0 && i < arr.length - 1);

        // Skip table separator alignment lines (e.g., | :--- | :--- |)
        if (cols.every(c => /^[:\s-]+$/.test(c.trim()))) {
          return;
        }

        if (!currentTable) {
          currentTable = { headers: cols, rows: [] };
        } else {
          currentTable.rows.push(cols);
        }
        return;
      }

      flushTable(lineIdx);

      const bullet = /^(\s*)[-*+]\s+(.*)$/.exec(line);
      const numbered = /^(\s*)(\d{1,3})[.)]\s+(.*)$/.exec(line);
      if (bullet || numbered) {
        const ordered = Boolean(numbered);
        const depth = Math.min(3, Math.floor(((bullet || numbered)[1] || '').replace(/\t/g, '  ').length / 2));
        const item = { text: ordered ? numbered[3] : bullet[2], depth };
        // A numbered list keeps its numbers; a switch of kind starts a new list.
        if (currentList && currentList.ordered !== ordered && depth === 0) flushList(lineIdx);
        if (!currentList) {
          currentList = [];
          currentList.ordered = ordered;
          currentList.start = ordered ? Number(numbered[2]) : undefined;
        }
        currentList.push(item);
        return;
      }

      if (/^>\s?/.test(trimmed)) {
        flushList(lineIdx);
        elements.push(
          <blockquote key={lineIdx} className="my-3 border-l-4 border-indigo-400/60 bg-indigo-50/40 py-1.5 pl-4 pr-2 text-[15px] leading-7 text-zinc-700 dark:bg-indigo-500/5 dark:text-zinc-300">
            {parseInlineFormatting(trimmed.replace(/^>\s?/, ''))}
          </blockquote>
        );
        return;
      }
      if (/^(-{3,}|\*{3,}|_{3,})$/.test(trimmed)) {
        flushList(lineIdx);
        elements.push(<hr key={lineIdx} className="my-5 border-zinc-200 dark:border-zinc-800" />);
        return;
      }

      flushList(lineIdx);

      if (trimmed.startsWith('#')) {
        const match = trimmed.match(/^(#{1,6})\s+(.*)$/);
        if (match) {
          const level = match[1].length;
          const content = match[2];
          const classes = level === 1 ? "mt-6 mb-3 text-[22px] font-bold leading-snug tracking-tight text-zinc-950 dark:text-white" :
                          level === 2 ? "mt-6 mb-2.5 border-b border-zinc-200 pb-1.5 text-[18px] font-semibold leading-snug tracking-tight text-zinc-950 dark:border-zinc-800 dark:text-white" :
                          "mt-4 mb-1.5 text-[15.5px] font-semibold text-zinc-900 dark:text-zinc-100";
          elements.push(React.createElement(`h${level}`, { key: lineIdx, className: classes }, parseInlineFormatting(content)));
          return;
        }
      }

      if (trimmed) {
        elements.push(
          <p key={lineIdx} className="my-2.5 text-left text-[15px] leading-7 text-zinc-800 dark:text-zinc-200">
            {parseInlineFormatting(trimmed)}
          </p>
        );
      }
    });

    flushTable(part.length);
    flushList(part.length);

    return <div key={index}>{elements}</div>;
  });

  return (
    <>
      {thinkElements}
      {markdownParts}
    </>
  );
};

/* Maths drawn properly (KaTeX). The old cleaner turned \\times, \\le, \\alpha,
   \\pi... into empty strings, so "a \\times b \\le \\pi" read "a  b  " - a wrong
   formula, not just an ugly one (owner, 2026-11-23). */
const texOf = (raw) => {
  let t = String(raw || '').trim();
  if (t.startsWith('$$') && t.endsWith('$$')) t = t.slice(2, -2);
  else if (t.startsWith('\\[') && t.endsWith('\\]')) t = t.slice(2, -2);
  else if (t.startsWith('\\(') && t.endsWith('\\)')) t = t.slice(2, -2);
  else if (t.startsWith('$') && t.endsWith('$')) t = t.slice(1, -1);
  return t.trim();
};
const MathTex = ({ tex, display }) => {
  let html = '';
  try { html = katex.renderToString(texOf(tex), { displayMode: display, throwOnError: false, output: 'html', strict: 'ignore', trust: false }); } catch { html = ''; }
  if (!html) return display ? <div className="my-4 font-mono text-sm">{tex}</div> : <code className="font-mono text-[0.9em]">{tex}</code>;
  return display
    ? <div className="my-4 overflow-x-auto overflow-y-hidden rounded-xl bg-zinc-50 px-4 py-3 text-center text-zinc-900 dark:bg-zinc-900/60 dark:text-zinc-100" dangerouslySetInnerHTML={{ __html: html }} />
    : <span className="text-zinc-900 dark:text-zinc-100" dangerouslySetInnerHTML={{ __html: html }} />;
};


/* Web answers cite their sources as [1], [2]... (backend/app/answer_engine.py).
   The sources of the message being drawn are provided here, and each [n]
   becomes a small link to that source; a number with no source stays text. */
const CitationContext = React.createContext([]);

const Citation = ({ n }) => {
  const sources = React.useContext(CitationContext);
  const source = sources[n - 1];
  if (!source?.url) return `[${n}]`;
  let host = '';
  try { host = new URL(source.url).hostname.replace(/^www\./, ''); } catch { /* keep blank */ }
  return (
    <a href={source.url} target="_blank" rel="noopener noreferrer"
       title={`${source.document_name || host} - ${host}`}
       className="mx-0.5 inline-flex h-4 min-w-4 items-center justify-center rounded-md bg-indigo-500/15 px-1 align-super text-[9px] font-black text-indigo-600 no-underline hover:bg-indigo-500 hover:text-white dark:text-indigo-300">
      {n}
    </a>
  );
};

const parseInlineFormatting = (text) => {
  if (!text) return '';

  // Split regex to capture block math ($$ or \[), inline math ($ or \(), bold (**), inline code (`) and citations [n]
  // Links too ([title](url), http(s) only - a reply cannot plant javascript:),
  // and web citations [n], which become numbered source badges.
  const parts = text.split(/(\[[^\]\n]+\]\(https?:\/\/[^\s)]+\)|\$\$[^$]+\$\$|\$[^$]+\$|\\\(.*?\\\)|\\\[.*?\\\]|\*\*.*?\*\*|`.*?`|\[\d{1,2}\](?!\())/g);

  return parts.map((part, i) => {
    if (!part) return null;

    const link = /^\[([^\]\n]+)\]\((https?:\/\/[^\s)]+)\)$/.exec(part);
    if (link) {
      return (
        <a key={i} href={link[2]} target="_blank" rel="noopener noreferrer"
          className="font-medium text-indigo-600 underline decoration-indigo-400/40 underline-offset-2 hover:decoration-indigo-500 dark:text-indigo-300 break-words">
          {cleanPlainText(link[1])}
        </a>
      );
    }
    const cite = /^\[(\d{1,2})\]$/.exec(part);
    if (cite) return <Citation key={i} n={Number(cite[1])} />;

    // Block Math
    if ((part.startsWith('$$') && part.endsWith('$$')) || (part.startsWith('\\[') && part.endsWith('\\]'))) {
      return <MathTex key={i} tex={part} display />;
    }

    // Inline Math
    if ((part.startsWith('$') && part.endsWith('$')) || (part.startsWith('\\(') && part.endsWith('\\)'))) {
      return <MathTex key={i} tex={part} />;
    }

    // Bold
    if (part.startsWith('**') && part.endsWith('**')) {
      return <strong key={i} className="font-semibold text-zinc-950 dark:text-white">{part.slice(2, -2)}</strong>;
    }

    // Inline Code
    if (part.startsWith('`') && part.endsWith('`')) {
      return <code key={i} className="rounded-md bg-zinc-100 px-1.5 py-0.5 font-mono text-[0.86em] text-rose-700 dark:bg-white/[0.07] dark:text-rose-300 break-words">{part.slice(1, -1)}</code>;
    }

    return cleanPlainText(part);
  });
};


/* Downloading what an answer drew: a table as Excel / CSV, a diagram as
 * SVG / PNG. Saved through saveBlob, so the desktop app asks where and every
 * download says that it happened. */
const plainCell = (text) => String(text || '').replace(/\*\*|__|`|~~/g, '').replace(/\[([^\]]+)\]\([^)]*\)/g, '$1').trim();

const TableTools = ({ headers, rows }) => {
  const [done, setDone] = useState('');
  const data = [headers.map(plainCell), ...rows.map((row) => row.map(plainCell))];
  const flash = (text) => { setDone(text); setTimeout(() => setDone(''), 1800); };
  const copy = async () => {
    try { await navigator.clipboard.writeText(data.map((r) => r.join('\t')).join('\n')); flash('Copied - paste into Excel or Sheets'); } catch { flash('Copy failed'); }
  };
  const csv = () => {
    const quote = (v) => (/[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
    const text = '\ufeff' + data.map((r) => r.map(quote).join(',')).join('\r\n');
    saveBlob(new Blob([text], { type: 'text/csv;charset=utf-8' }), 'SMARAN table.csv').catch(() => {});
  };
  const excel = async () => {
    try {
      const XLSX = await import('xlsx');
      // Numbers as numbers, so the sheet can sum them.
      const typed = data.map((r, i) => r.map((v) => (i > 0 && /^-?[\d,]+(\.\d+)?$/.test(v) ? Number(v.replace(/,/g, '')) : v)));
      const sheet = XLSX.utils.aoa_to_sheet(typed);
      sheet['!cols'] = headers.map((_, c) => ({ wch: Math.min(48, Math.max(10, ...typed.map((r) => String(r[c] ?? '').length + 2))) }));
      const book = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(book, sheet, 'Table');
      const bytes = XLSX.write(book, { bookType: 'xlsx', type: 'array' });
      await saveBlob(new Blob([bytes], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), 'SMARAN table.xlsx');
    } catch (error) { flash(`Excel failed: ${error?.message || error}`); }
  };
  const button = 'rounded-md px-2 py-0.5 text-[10px] font-bold text-zinc-500 hover:bg-zinc-200 hover:text-zinc-900 dark:text-zinc-400 dark:hover:bg-zinc-800 dark:hover:text-white';
  return (
    <div className="flex items-center justify-end gap-1 border-b border-zinc-200 bg-zinc-50 px-2 py-1 dark:border-zinc-800 dark:bg-zinc-900/60">
      {done && <span className="mr-auto text-[10px] font-semibold text-emerald-600 dark:text-emerald-400">{done}</span>}
      <button type="button" onClick={copy} className={button} title="Copy as a table for Excel or Google Sheets">Copy</button>
      <button type="button" onClick={csv} className={button} title="Download as CSV">CSV</button>
      <button type="button" onClick={excel} className={button} title="Download as an Excel workbook">Excel</button>
    </div>
  );
};

const svgFile = (code) => {
  const text = String(code || '').trim();
  return /^<svg[\s>]/i.test(text) && !/<script|on\w+\s*=|<foreignObject/i.test(text) ? text : '';
};

const downloadSvg = async (code, format) => {
  const svg = svgFile(code);
  if (!svg) return;
  const svgBlob = new Blob([svg.includes('xmlns=') ? svg : svg.replace('<svg', '<svg xmlns="http://www.w3.org/2000/svg"')], { type: 'image/svg+xml' });
  if (format === 'svg') { await saveBlob(svgBlob, 'SMARAN diagram.svg'); return; }
  const url = URL.createObjectURL(svgBlob);
  try {
    const image = await new Promise((resolve, reject) => { const img = new Image(); img.onload = () => resolve(img); img.onerror = () => reject(new Error('The diagram could not be drawn.')); img.src = url; });
    const box = /viewBox\s*=\s*["']\s*[-\d.]+[\s,]+[-\d.]+[\s,]+([\d.]+)[\s,]+([\d.]+)/i.exec(svg);
    const width = Number(box?.[1]) || image.naturalWidth || 1200;
    const height = Number(box?.[2]) || image.naturalHeight || 800;
    const scale = Math.max(1, Math.min(4, 2400 / width));          // sharp enough for slides and print
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(width * scale); canvas.height = Math.round(height * scale);
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
    const png = await new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
    if (png) await saveBlob(png, 'SMARAN diagram.png');
  } finally { URL.revokeObjectURL(url); }
};

const CodeBlock = ({ code, language }) => {
  const [copied, setCopied] = useState(false);
  const langLower = (language || '').toLowerCase();
  const isMayaOr3D = /maya\.cmds|cmds\.poly|bpy\.|three\.js|three\/|webgl|create_jarvis_ring|polyTorus|polySphere|polyCube|polyCylinder/i.test(code);
  const isMermaid = langLower === 'mermaid';
  const [drawn, setDrawn] = useState('');          // the diagram's SVG, for PNG/SVG downloads
  const isHtmlOrWeb = !isMayaOr3D && !isMermaid && (langLower === 'html' || langLower === 'htm' || langLower === 'svg' || langLower === 'xml' || /<!doctype html|<html|<body|<div|<script/i.test(code));

  const [viewMode, setViewMode] = useState(isMayaOr3D ? '3d' : isMermaid ? 'diagram' : (isHtmlOrWeb ? 'preview' : 'code'));
  const [iframeKey, setIframeKey] = useState(0);

  const handleCopy = () => {
    navigator.clipboard.writeText(code);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };
  const handleOpenNewTab = () => {
    const blob = new Blob([code], { type: 'text/html;charset=utf-8' });
    const blobUrl = URL.createObjectURL(blob);
    window.open(blobUrl, '_blank');
  };

  return (
    <div className="my-4 rounded-2xl border border-zinc-200 dark:border-zinc-800/80 overflow-hidden bg-zinc-950 shadow-xl animate-in fade-in duration-200">
      {/* Code / Preview / 3D Simulation Header Toolbar */}
      <div className="flex flex-wrap items-center justify-between px-3.5 py-2 border-b border-zinc-850 bg-zinc-900/90 text-[11px] font-mono text-zinc-300 gap-2">
        <div className="flex items-center gap-2">
          {/* The language badge and the mode switcher are gone for ordinary code
              blocks. On a Python answer the header carried "</> PYTHON" and a
              "Source Code" tab that only ever selected the view already on
              screen - chrome around a listing whose one useful action is Copy.

              The switcher survives where there is genuinely another view to
              reach: an HTML block that can render, or a Maya/3D script. Without
              it, opening Live Preview would leave no way back to the source. */}
          {(isHtmlOrWeb || isMayaOr3D || isMermaid) && (
          <div className="flex items-center bg-zinc-800/90 rounded-lg p-0.5 border border-zinc-700/80">
            {isMermaid && (
              <button
                onClick={() => setViewMode('diagram')}
                className={`px-2.5 py-1 rounded-md text-[10px] font-bold flex items-center gap-1 transition-all cursor-pointer ${
                  viewMode === 'diagram' ? 'bg-indigo-600 text-white shadow-xs' : 'text-zinc-400 hover:text-white'
                }`}
              >
                <Eye className="w-3 h-3" />
                <span>Diagram</span>
              </button>
            )}
            {isMayaOr3D && (
              <button
                onClick={() => setViewMode('3d')}
                className={`px-2.5 py-1 rounded-md text-[10px] font-bold flex items-center gap-1 transition-all cursor-pointer ${
                  viewMode === '3d' ? 'bg-cyan-500 text-black font-black shadow-xs' : 'text-zinc-400 hover:text-white'
                }`}
              >
                <Eye className="w-3 h-3" />
                <span>3D Simulation</span>
              </button>
            )}

            {isHtmlOrWeb && (
              <button
                onClick={() => setViewMode('preview')}
                className={`px-2.5 py-1 rounded-md text-[10px] font-bold flex items-center gap-1 transition-all cursor-pointer ${
                  viewMode === 'preview' ? 'bg-indigo-600 text-white shadow-xs' : 'text-zinc-400 hover:text-white'
                }`}
              >
                <Eye className="w-3 h-3" />
                <span>Live Preview</span>
              </button>
            )}

            <button
              onClick={() => setViewMode('code')}
              className={`px-2.5 py-1 rounded-md text-[10px] font-bold flex items-center gap-1 transition-all cursor-pointer ${
                viewMode === 'code' ? 'bg-indigo-600 text-white shadow-xs' : 'text-zinc-400 hover:text-white'
              }`}
            >
              <Code2 className="w-3 h-3" />
              <span>Source Code</span>
            </button>
          </div>
          )}
        </div>

        <div className="flex items-center gap-2">
          {/* Reload Preview */}
          {isHtmlOrWeb && viewMode === 'preview' && (
            <button
              onClick={() => setIframeKey((k) => k + 1)}
              title="Reload preview"
              className="p-1 rounded-md text-zinc-600 dark:text-zinc-400 hover:text-white hover:bg-zinc-800 transition-colors cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" />
            </button>
          )}

          {/* A drawn diagram: as a picture to keep or share */}
          {(svgFile(code) || (isMermaid && drawn)) && (
            <>
              <button type="button" onClick={() => downloadSvg(isMermaid ? drawn : code, 'png')} title="Download the diagram as a PNG picture"
                      className="flex items-center gap-1 px-2 py-1 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-[10px] font-bold transition-all cursor-pointer">
                PNG
              </button>
              <button type="button" onClick={() => downloadSvg(isMermaid ? drawn : code, 'svg')} title="Download the diagram as SVG (sharp at any size)"
                      className="flex items-center gap-1 px-2 py-1 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-300 hover:text-white text-[10px] font-bold transition-all cursor-pointer border border-zinc-700">
                SVG
              </button>
            </>
          )}

          {/* Open In New Tab */}
          {isHtmlOrWeb && (
            <button
              onClick={handleOpenNewTab}
              title="Open in full browser window"
              className="flex items-center gap-1 px-2 py-1 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-300 hover:text-white text-[10px] font-bold transition-all cursor-pointer border border-zinc-700"
            >
              <ExternalLink className="w-3 h-3" />
              <span className="hidden sm:inline">New Tab</span>
            </button>
          )}

          {/* Copy Code */}
          <button
            onClick={handleCopy}
            className="flex items-center gap-1 px-2 py-1 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-300 hover:text-white text-[10px] font-bold transition-all cursor-pointer border border-zinc-700"
          >
            {copied ? (
              <>
                <Check className="w-3 h-3 text-emerald-400" />
                <span className="text-emerald-400">Copied</span>
              </>
            ) : (
              <>
                <Copy className="w-3 h-3" />
                <span>Copy</span>
              </>
            )}
          </button>
        </div>
      </div>

      {/* Main Body: 3D Maya Viewport, Live Iframe Sandbox, Console Output, or Code Editor */}
      {isMermaid && viewMode === 'diagram' ? (
        <div className="bg-white p-4 dark:bg-zinc-900">
          <MermaidDiagram code={code} onSvg={setDrawn} />
        </div>
      ) : isMayaOr3D && viewMode === '3d' ? (
        <div className="p-3 bg-[#07090e]">
          <Maya3DCanvas code={code} />
        </div>
      ) : isHtmlOrWeb && viewMode === 'preview' ? (
        <div className="relative w-full bg-white dark:bg-zinc-900 min-h-[380px] max-h-[550px] overflow-hidden flex flex-col">
          <iframe
            key={iframeKey}
            srcDoc={code}
            title="SMARAN Live Interactive Artifact Preview"
            sandbox="allow-scripts allow-modals allow-forms allow-popups"
            className="w-full h-[420px] border-0 bg-white"
          />
        </div>
      ) : (
        <pre className="p-4 overflow-x-auto font-mono text-[11px] bg-[#09090b] text-zinc-300 leading-relaxed text-left whitespace-pre-wrap break-words [overflow-wrap:anywhere] sm:whitespace-pre sm:[overflow-wrap:normal] max-h-[500px]">
          <code>{code}</code>
        </pre>
      )}
    </div>
  );
};

// Live pipeline step indicator shown while AI is processing
/* What the model is doing, as far as anything here actually knows.
 *
 * This was a five-stage display driven by setInterval: every 1500ms it moved
 * to the next entry in a fixed list and reported (step + 1) / 5 as a
 * percentage. The stages claimed specific work - "Fetching Live Web & Video
 * Evidence", "Retrieving YouTube transcripts", "Querying vLLM / Ollama local
 * neural weights in VRAM" - none of which it had any way to observe, and all
 * of which were shown for a plain question answered by a cloud provider with
 * no URL in it. The percentage measured nothing but the clock, and reached
 * 100% while the answer was still being written.
 *
 * What is left is what can be known: the elapsed time, how much has arrived,
 * and - once the stream says so - the model that is answering and where it is
 * running. Before the first token there is genuinely nothing to report beyond
 * having asked, and it says that instead of inventing a stage.
 */
const ThinkingIndicator = ({ model, source, received = 0 }) => {
  const label = model ? `${model} is answering` : 'Waiting for the model';
  const detail = [source, received > 0 ? null : 'no output yet']
    .filter(Boolean).join(' · ');

  return (
    <div className="w-full max-w-md">
      <GenerationProgress label={label} detail={detail} received={received} />
    </div>
  );
};

const MediaPreviewCard = ({ text }) => {
  if (!text || typeof text !== 'string') return null;

  // Detect ALL YouTube video IDs
  const ytRegex = /(?:youtube\.com\/(?:watch\?[^\s]*?v=|shorts\/|live\/)|youtu\.be\/)([\w-]{6,})/gi;
  const videoIds = [];
  let m;
  while ((m = ytRegex.exec(text)) !== null) {
    if (!videoIds.includes(m[1])) videoIds.push(m[1]);
  }

  // Detect all Web URLs (excluding YouTube)
  const allUrls = text.match(/https?:\/\/[^\s<>\][)(]+/gi) || [];
  const webUrls = allUrls.filter(u => !u.includes('youtube.com') && !u.includes('youtu.be'));
  const cleanWebUrls = webUrls.map(u => u.replace(/[.,;:!?)]+$/, '')).filter((v, i, a) => a.indexOf(v) === i);

  if (videoIds.length === 0 && cleanWebUrls.length === 0) return null;

  return (
    <div className="mt-2 space-y-3 w-full max-w-none text-left">
      {videoIds.map((vid, idx) => (
        <div key={idx} className="w-full rounded-2xl border border-red-500/40 bg-gradient-to-br from-red-950/30 via-zinc-950 to-zinc-900 overflow-hidden shadow-[0_0_25px_rgba(239,68,68,0.2)] transition-all hover:border-red-500/60">
          <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 bg-red-500/10 border-b border-red-500/20 text-xs font-bold text-red-400">
            <span className="flex items-center gap-2 px-3 py-1 rounded-full bg-red-500/20 border border-red-500/30 text-red-400 font-extrabold text-[11px] shrink-0 shadow-xs">
              <svg className="w-4 h-4 text-red-500 fill-current" viewBox="0 0 24 24"><path d="M23.498 6.186a3.016 3.016 0 0 0-2.122-2.136C19.505 3.545 12 3.545 12 3.545s-7.505 0-9.377.505A3.017 3.017 0 0 0 .502 6.186C0 8.07 0 12 0 12s0 3.93.502 5.814a3.016 3.016 0 0 0 2.122 2.136c1.871.505 9.376.505 9.376.505s7.505 0 9.377-.505a3.015 3.015 0 0 0 2.122-2.136C24 15.93 24 12 24 12s0-3.93-.502-5.814zM9.545 15.568V8.432L15.818 12l-6.273 3.568z"/></svg>
              YouTube Video {idx + 1}
            </span>
            <a
              href={`https://www.youtube.com/watch?v=${vid}`}
              target="_blank"
              rel="noopener noreferrer"
              className="hover:bg-red-600 px-3 py-1 rounded-full bg-red-500/80 text-white font-extrabold text-[11px] flex items-center gap-1.5 shadow-md transition-all shrink-0 cursor-pointer"
            >
              Watch on YouTube ↗
            </a>
          </div>
          <div className="relative aspect-video w-full bg-black">
            <iframe
              src={`https://www.youtube-nocookie.com/embed/${vid}`}
              title={`YouTube Video Player ${idx + 1}`}
              className="absolute inset-0 w-full h-full border-0"
              allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
              allowFullScreen
            />
          </div>
        </div>
      ))}

      {cleanWebUrls.length > 0 && (
        <div className="space-y-3 w-full max-w-none text-left">
          {cleanWebUrls.map((url, idx) => (
            <div key={idx} className="rounded-2xl border border-indigo-500/40 bg-gradient-to-br from-indigo-950/30 via-zinc-950 to-zinc-900 p-4 shadow-[0_0_25px_rgba(99,102,241,0.2)] transition-all hover:border-indigo-500/60">
              <div className="flex flex-wrap items-center justify-between gap-3 mb-2">
                <div className="flex items-center gap-2 min-w-0">
                  <img
                    src={`https://www.google.com/s2/favicons?domain=${(() => { try { return new URL(url).hostname; } catch { return 'website'; } })()}&sz=64`}
                    alt="Website Favicon"
                    className="w-4 h-4 rounded shrink-0 bg-white p-0.5"
                    onError={(e) => { e.target.style.display = 'none'; }}
                  />
                  <span className="text-xs font-black text-indigo-400 truncate tracking-wide">
                    {(() => { try { return new URL(url).hostname; } catch { return url; } })()}
                  </span>
                </div>
                <a
                  href={url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="px-3 py-1 rounded-full bg-indigo-600 hover:bg-indigo-700 text-white font-extrabold text-[11px] flex items-center gap-1.5 shadow-md transition-all shrink-0 cursor-pointer"
                >
                  Visit Website ↗
                </a>
              </div>
              <p className="text-xs text-zinc-300 font-mono truncate">
                {url}
              </p>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};

const extractBackendMeasurements = (payload = {}) => {
  const hasOwn = (key) => Object.prototype.hasOwnProperty.call(payload, key);
  /* A placeholder is not an answer.
   *
   * This took the first non-empty of the three, and the local path always
   * sends token_measurement_source - set to the literal string "unavailable"
   * when nothing local measured anything. A non-empty string wins a truthiness
   * test, so "unavailable" beat the real execution_source sitting behind it,
   * and every cloud answer reported its source as Unavailable. The provider
   * that answered was in the payload the whole time. */
  const PLACEHOLDER = /^(unavailable|unknown|none|not[_ -]?measured)$/i;
  const measurementSource = [
    payload.token_measurement_source,
    payload.measurement_source,
    payload.execution_source,
  ].find((value) => typeof value === 'string' && value.trim() && !PLACEHOLDER.test(value.trim()))?.trim() || '';
  const hasVerifiedSource = Boolean(measurementSource);
  const messagePatch = {};
  const fieldMap = {
    token_count: 'backendTokenCount',
    prompt_tokens: 'backendPromptTokens',
    total_context: 'backendContextTokens',
    context_remaining: 'backendContextRemaining',
    execution_time_sec: 'backendExecutionTimeSec',
    response_time_ms: 'backendResponseTimeMs',
    tokens_per_sec: 'backendTokensPerSec',
    local_datetime: 'backendLocalDatetime',
    first_token_ms: 'backendFirstTokenMs',
    route_task: 'routeTask',
    route_task_label: 'routeTaskLabel',
    fallback_reason: 'fallbackReason',
  };

  Object.entries(fieldMap).forEach(([backendKey, messageKey]) => {
    if (hasOwn(backendKey)) messagePatch[messageKey] = payload[backendKey];
  });
  if (hasOwn('model_routed') && payload.model_routed) messagePatch.backendModel = payload.model_routed;
  if (measurementSource) messagePatch.measurementSource = measurementSource;

  const finiteReportedNumber = (key) => {
    if (!hasOwn(key) || payload[key] === null || payload[key] === '') return null;
    const value = Number(payload[key]);
    return Number.isFinite(value) && value >= 0 ? value : null;
  };
  const telemetryPatch = hasVerifiedSource ? { token_measurement_source: measurementSource } : null;
  if (telemetryPatch) {
    const tokensPerSecond = finiteReportedNumber('tokens_per_sec');
    const responseTimeMs = finiteReportedNumber('response_time_ms');
    const totalTokens = finiteReportedNumber('token_count');
    if (tokensPerSecond !== null) {
      telemetryPatch.tokens_per_sec = tokensPerSecond;
      telemetryPatch.avg_tokens_per_sec = tokensPerSecond;
    }
    if (responseTimeMs !== null) telemetryPatch.response_time_ms = responseTimeMs;
    if (totalTokens !== null) telemetryPatch.total_tokens = totalTokens;
  }

  return {
    hasPayload: Object.keys(messagePatch).length > 0,
    messagePatch,
    telemetryPatch,
  };
};

// Per-message row with Gemini-style copy / re-use / delete actions 
/** An answer as a file, laid out the way the chat shows it (headings, lists,
 * tables, code). The rendered HTML goes to the backend, which keeps only
 * document tags and makes the PDF. */
async function answerFile(msg, bodyEl, format = 'pdf') {
  const firstLine = String(msg.content || '').split('\n').map((line) => line.replace(/^[#>*\-\s]+/, '').trim()).find(Boolean) || 'SMARAN.AI answer';
  const title = firstLine.replace(/[*_`[\]]/g, '').slice(0, 80);
  // A phone with no computer linked makes the file itself (utils/textPdf.js).
  const { isNativeApp, loadLink } = await import('../utils/hostLink');
  if (isNativeApp() && !loadLink()?.url) {
    const { canMakePdf, markdownPdf, markdownDocx } = await import('../utils/textPdf');
    const base = title.replace(/[\\/:*?"<>|]+/g, ' ').trim().slice(0, 60) || 'SMARAN answer';
    if (canMakePdf(`${title}\n${msg.content}`)) return { blob: markdownPdf(msg.content || '', title), name: `${base}.pdf`, title };
    return { blob: await markdownDocx(msg.content || '', title), name: `${base}.docx`, title };
  }
  const response = await fetchWithAuth(`${API_BASE}/api/pages/answer-export`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ title, format, text: msg.content || '', html: bodyEl?.innerHTML || '' }),
  });
  if (!response.ok) throw new Error(`Export failed (HTTP ${response.status})`);
  const header = response.headers.get('content-disposition') || '';
  const star = /filename\*=UTF-8''([^;]+)/i.exec(header);
  const name = (star && decodeURIComponent(star[1])) || /filename="([^"]+)"/.exec(header)?.[1] || `SMARAN answer.${format}`;
  return { blob: await response.blob(), name, title };
}

const MessageRowImpl = ({ msg, onEdit, onDelete, onTryAnotherModel, isSpeakingAudio, stopSpeaking, speakText, onConfirmDesktopAction, onCancelDesktopAction, audioEnabled, selectedLanguage }) => {
  const [copied, setCopied] = React.useState(false);
  const [exporting, setExporting] = React.useState('');
  const bodyRef = React.useRef(null);
  const exportAnswer = async (mode) => {
    if (exporting) return;
    setExporting(mode);
    try {
      const { blob, name, title } = await answerFile(msg, bodyRef.current, 'pdf');
      if (mode === 'share') await shareBlob(blob, name, title);
      else await saveBlob(blob, name);
    } catch (error) {
      window.dispatchEvent(new CustomEvent('smaran:notice', { detail: { text: `Could not make the PDF: ${error?.message || error}` } }));
    } finally { setExporting(''); }
  };
  const [isEditing, setIsEditing] = React.useState(false);
  const [editText, setEditText] = React.useState(msg.content);

  const handleCopy = () => {
    navigator.clipboard.writeText(msg.content);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };



  const handleSave = () => {
    if (editText.trim() && editText.trim() !== msg.content) {
      onEdit(msg.id, editText.trim());
    }
    setIsEditing(false);
  };

  const handleCancel = () => {
    setEditText(msg.content);
    setIsEditing(false);
  };

  return (
    <div
      className={`flex gap-3 animate-in fade-in slide-in-from-bottom-2 duration-200 group/row ${
        msg.role === 'user' ? 'justify-end' : 'justify-start'
      }`}
    >
      {/* 3D AI Avatar Badge — self-start ensures no vertical stretching */}
      {msg.role !== 'user' && (
        <div className="relative shrink-0 self-start h-8 sm:h-9 mt-1 select-none group cursor-pointer">
          <div className={`absolute inset-0 rounded-xl bg-gradient-to-tr from-indigo-600 via-purple-600 to-amber-500 blur-[3px] transition-all duration-300 ${
            msg.isLoading ? 'animate-pulse opacity-100' : 'opacity-60 group-hover:opacity-100'
          }`} />
          <div className="relative w-8 h-8 sm:w-9 sm:h-9 rounded-xl bg-gradient-to-br from-zinc-950 via-zinc-900 to-black border border-indigo-500/40 flex items-center justify-center shadow-[0_0_14px_rgba(99,102,241,0.35)] overflow-hidden">
            <span className="absolute w-1.5 h-1.5 rounded-full bg-indigo-400 animate-ping opacity-75" />
            <Bot className="w-4 h-4 sm:w-4.5 sm:h-4.5 text-indigo-300 filter drop-shadow-[0_0_6px_rgba(99,102,241,0.8)]" />
          </div>
        </div>
      )}

      <div className={`flex flex-col min-w-0 ${
        msg.role === 'user' ? 'items-end max-w-[90%] sm:max-w-[620px]' : 'items-start w-full'
      }`}>
        {/* Bubble */}
        {/* translate="no": a message is the person's or the model's own
            words, never swapped by Display Language (utils/domTranslate). */}
        <div ref={bodyRef} translate="no" className={`p-4 ${
          msg.role === 'user'
            ? 'bg-[#f0f4f9] dark:bg-[#2f2f30] text-[#1f1f1f] dark:text-[#e3e3e3] rounded-[24px] font-semibold text-left shadow-xs border border-zinc-200/40 dark:border-zinc-800/60 hover:shadow-[0_0_14px_rgba(99,102,241,0.06)] dark:hover:shadow-[0_0_16px_rgba(99,102,241,0.09)] transition-shadow duration-300'
            : `bg-transparent text-[#1f1f1f] dark:text-[#e3e3e3] text-left w-full ${msg.isLoading ? 'border-l-2 border-indigo-400/40 dark:border-indigo-500/40 pl-3' : ''}`
        }`}>
          {msg.role === 'user' ? (
            <div className="space-y-2 text-left">
              {/* If we have a vision file reference, render it! */}
              {(() => {
                let imageUrl = msg.imagePreview; // Local blob URL during active session

                // If loaded from history database, parse msg.references
                if (!imageUrl && msg.references && Array.isArray(msg.references)) {
                  const visionRef = msg.references.find(r => r.type === 'vision');
                  if (visionRef && visionRef.url) {
                    imageUrl = `${API_BASE}${visionRef.url}`;
                  }
                } else if (!imageUrl && typeof msg.references === 'string') {
                  try {
                    const parsed = JSON.parse(msg.references);
                    if (Array.isArray(parsed)) {
                      const visionRef = parsed.find(r => r.type === 'vision');
                      if (visionRef && visionRef.url) {
                        imageUrl = `${API_BASE}${visionRef.url}`;
                      }
                    }
                  } catch  {}
                }

                if (imageUrl) {
                  return (
                    <div className="max-w-[320px] rounded-2xl overflow-hidden border border-zinc-200 dark:border-zinc-800 shadow-xs mb-2">
                      <img 
                        src={imageUrl} 
                        alt="Uploaded visual resource" 
                        className="w-full h-auto max-h-[220px] object-cover"
                        onError={(e) => {
                          e.target.style.display = 'none'; // hide broken images gracefully
                        }}
                      />
                    </div>
                  );
                }
                return null;
              })()}

              {isEditing ? (
                <div className="w-full min-w-0 max-w-full flex flex-col gap-2 mt-1">
                  <textarea
                    value={editText}
                    onChange={(e) => setEditText(e.target.value)}
                    className="w-full p-2.5 bg-white dark:bg-zinc-800 border border-indigo-500/50 rounded-xl text-xs sm:text-sm text-zinc-950 dark:text-zinc-200 outline-none focus:ring-1 focus:ring-indigo-500 font-normal leading-relaxed resize-y min-h-[60px]"
                  />
                  <div className="flex gap-2 justify-end">
                    <button
                      onClick={handleCancel}
                      className="px-3 py-1.5 rounded-lg border border-zinc-200 dark:border-zinc-700 hover:bg-zinc-150 dark:hover:bg-zinc-800 text-[10px] font-bold text-zinc-600 dark:text-zinc-400 transition-all cursor-pointer"
                    >
                      Cancel
                    </button>
                    <button
                      onClick={handleSave}
                      className="px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-[10px] font-bold text-white transition-all cursor-pointer shadow-xs"
                    >
                      Save & Send
                    </button>
                  </div>
                </div>
              ) : (
                <>
                  <p className="text-sm font-bold whitespace-pre-wrap leading-relaxed text-left">
                    {/* Parse out the  [Uploaded filename.png] text visual indicator to clean up bubble view if we rendered the image above */}
                    {msg.content.replace(/^\s*\[Uploaded\s+[^\]]+\]\s*/, '')}
                  </p>
                  <MediaPreviewCard text={msg.content} />
                </>
              )}
            </div>
          ) : (
            <>
              {msg.agentSteps && <AgentSteps steps={msg.agentSteps} runId={msg.agentRunId} live={msg.isLoading} checkpoint={msg.agentCheckpoint} todos={msg.agentTodos} />}
              {/* What the web research is doing, while it does it - searching,
                  which pages are being read - instead of a silent wait. */}
              {msg.isLoading && !msg.content && msg.researchSteps?.length > 0 && (
                <ul className="mb-2 space-y-1 text-[11px] text-zinc-600 dark:text-zinc-400" aria-label="Research steps">
                  {msg.researchSteps.map((step) => (
                    <li key={`${step.stage}-${step.round || 1}`} className="flex flex-wrap items-center gap-1.5">
                      <span className={`h-1.5 w-1.5 rounded-full ${step.stage === 'done' ? 'bg-emerald-500' : 'animate-pulse bg-indigo-500'}`} />
                      <span className="font-semibold text-zinc-700 dark:text-zinc-200">{step.text}</span>
                      {step.queries?.length > 0 && <span className="truncate">— {step.queries.join(' · ')}</span>}
                      {step.sources?.length > 0 && <span className="truncate">— {step.sources.map((src) => src.domain).join(', ')}</span>}
                    </li>
                  ))}
                </ul>
              )}
              {(() => {
                let refs = msg.references;
                if (typeof refs === 'string') { try { refs = JSON.parse(refs); } catch { refs = []; } }
                const webSources = Array.isArray(refs) ? refs.filter((r) => r?.url) : [];
                if (!webSources.length) return <MarkdownText text={msg.content} />;
                // "**Related**" and the lines under it become buttons, not text.
                const split = String(msg.content || '').split(/\n\s*\*{0,2}Related(?: questions)?\*{0,2}:?\s*\n/i);
                const body = split[0];
                const related = Array.isArray(msg.related) && msg.related.length ? msg.related.slice(0, 3)
                  : !msg.isLoading && split.length > 1
                  ? split[1].split('\n').map((l) => l.replace(/^\s*[-*\d.)]+\s*/, '').trim()).filter((l) => l.length > 3).slice(0, 3)
                  : [];
                return (
                  <CitationContext.Provider value={webSources}>
                    {msg.research && (
                      <p className="mb-2 text-[11px] font-semibold text-zinc-600 dark:text-zinc-400">
                        Searched {msg.research.queries?.length || 1} {msg.research.queries?.length === 1 ? 'query' : 'queries'} · {msg.research.sources} sources · read {msg.research.read} {msg.research.read === 1 ? 'page' : 'pages'}
                      </p>
                    )}
                    <MarkdownText text={body} />
                    <div className="mt-3 flex flex-wrap gap-1.5" aria-label="Sources">
                      {(() => {
                        // Once the answer is written, only the pages it cites
                        // are its sources. "Say hello" with web on answered
                        // "Hello!" under six cards for TikTok and YouTube.
                        const cited = new Set([...String(body).matchAll(/(?:\[|【)(\d{1,2})(?:\]|】)/g)].map((m) => Number(m[1])));
                        const numbered = webSources.map((src, i) => ({ ...src, n: src.n || i + 1 }));
                        return msg.isLoading ? numbered.slice(0, 8) : numbered.filter((src) => cited.has(src.n));
                      })().map((src) => {
                        let host = '';
                        try { host = new URL(src.url).hostname.replace(/^www\./, ''); } catch { /* keep blank */ }
                        return (
                          <a key={src.url} href={src.url} target="_blank" rel="noopener noreferrer" title={src.document_name}
                             className="inline-flex max-w-[220px] items-center gap-1.5 rounded-lg border border-zinc-200 bg-white/60 px-2 py-1 text-[11px] text-zinc-600 hover:border-indigo-400 dark:border-zinc-800 dark:bg-zinc-900/60 dark:text-zinc-300">
                            <span className="font-black text-indigo-500">{src.n}</span>
                            <span className="truncate">{host || src.document_name}</span>
                          </a>
                        );
                      })}
                    </div>
                    {/* The citations checked after the answer (Liu et al., 2023):
                        how many sentences carry one, and how many of those the
                        cited pages actually support. Measured, not assumed. */}
                    {msg.verification && msg.verification.cited_sentences > 0 && (
                      <p className="mt-2 text-[10px] font-mono text-zinc-600 dark:text-zinc-400">
                        Citations checked: {msg.verification.cited_sentences} of {msg.verification.sentences} sentences cited
                        {msg.verification.citation_support !== null && msg.verification.citation_support !== undefined
                          ? ` · ${Math.round(msg.verification.citation_support * 100)}% match their sources` : ''}
                        {msg.verification.invalid_citations ? ` · ${msg.verification.invalid_citations} broken removed` : ''}
                      </p>
                    )}
                    {related.length > 0 && (
                      <div className="mt-3 space-y-1" aria-label="Related questions">
                        <p className="text-[11px] font-black uppercase tracking-wider text-zinc-600 dark:text-zinc-400">Related</p>
                        {related.map((q) => (
                          <button key={q} type="button" onClick={() => window.dispatchEvent(new CustomEvent('smaran:send-prompt', { detail: { prompt: q } }))}
                                  className="block w-full rounded-lg border border-zinc-200 px-3 py-1.5 text-left text-xs text-zinc-700 hover:border-indigo-400 hover:text-indigo-600 dark:border-zinc-800 dark:text-zinc-300 dark:hover:text-indigo-300">
                            {q}
                          </button>
                        ))}
                      </div>
                    )}
                  </CitationContext.Provider>
                );
              })()}

              {/* No stats card while the words are still arriving: it showed
                  a row of dashes under a half-written answer (2026-11-22). */}
              {!msg.isLoading && !msg.writing && msg.content && (() => {
                const firstReportedNumber = (...values) => {
                  for (const value of values) {
                    if (value === null || value === undefined || value === '') continue;
                    const numericValue = Number(value);
                    if (Number.isFinite(numericValue) && numericValue >= 0) return numericValue;
                  }
                  return null;
                };
                const measurementSource = [
                  msg.measurementSource,
                  msg.token_measurement_source,
                  msg.measurement_source,
                  msg.execution_source,
                ].find((value) => typeof value === 'string' && value.trim())?.trim() || '';
                const hasVerifiedSource = Boolean(measurementSource) && !/^(unavailable|unknown|none|not[_ -]?measured)$/i.test(measurementSource);
                const modelName = msg.backendModel || msg.model_used || msg.modelUsed || msg.model_routed || '';
                // Always attempt to read actual numeric values from the message -
                // do NOT gate behind hasVerifiedSource.  The backend sends real
                // numbers even when it forgets to label the source string.
                const tokensPerSecond = firstReportedNumber(msg.backendTokensPerSec, msg.tokens_per_sec);
                const executionSeconds = firstReportedNumber(msg.backendExecutionTimeSec, msg.execution_time_sec);
                const responseMilliseconds = firstReportedNumber(msg.backendResponseTimeMs, msg.response_time_ms);
                const tokenCount = firstReportedNumber(msg.backendTokenCount, msg.token_count);
                const firstTokenMs = firstReportedNumber(msg.backendFirstTokenMs, msg.first_token_ms);
                const TASK_WORDS = { chat: 'conversation', code: 'coding', reasoning: 'reasoning', writing: 'long writing', design: 'a designed page', vision: 'reading an image', search: 'web research' };
                const routeTask = msg.routeTaskLabel || TASK_WORDS[msg.routeTask || msg.route_task] || '';
                const fallbackReason = msg.fallbackReason || msg.fallback_reason || '';
                const responseTime = executionSeconds !== null
                                  ? `${safeToFixed(executionSeconds, 2) || "0"} s`
                                  : responseMilliseconds !== null
                                    ? `${safeToFixed(responseMilliseconds / 1000, 2) || "0"} s`
                                    : '—';
                // Context and Source were removed at the owner's request: Context was
                // almost always "—", and Source repeated the measuring method in
                // words nobody needed under every reply.
                const measurements = [
                                  ['AI model', modelName ? modelName.split('/').pop() : '—'],
                                  ['Speed', tokensPerSecond === null ? '—' : `${safeToFixed(tokensPerSecond, 1) || "0"} tok/s`],
                                  ['First token', firstTokenMs === null ? '—' : firstTokenMs >= 1000 ? `${safeToFixed(firstTokenMs / 1000, 2)} s` : `${Math.round(firstTokenMs)} ms`],
                                  ['Response time', responseTime],
                                  ['Total tokens', tokenCount === null ? '—' : msg.tokens_estimated ? `~${tokenCount} (estimate)` : `${tokenCount}`],
                                ];

                /* These readings come from the backend. On a phone answering
                   from the device there is no backend to report them, so the
                   whole card would say "Not measured" six times - a panel
                   whose only content is its own absence. */
                // An app card is not a model reply: nothing was measured.
                if (APP_MARKER.test(String(msg.content || '').trim())) return null;
                if (msg.onDevice) {
                  const label = PROVIDER_LABEL[msg.onDevice.provider] || msg.onDevice.provider;
                  const st = msg.onDevice.stats;
                  /* A cloud model: timing measured on this phone, token
                     counts as the provider reported them. A number the
                     provider did not report is said to be missing, never
                     estimated (owner, 2026-11-23). */
                  if (st?.cloud) {
                    const ms = (v) => (Number.isFinite(v) ? (v >= 1 ? `${safeToFixed(v, 2)} s` : `${Math.round(v * 1000)} ms`) : 'not measured');
                    const tiles = [
                      ['Speed', Number.isFinite(st.decodeSpeed) ? safeToFixed(st.decodeSpeed, 1) : '—', 'tok/s'],
                      ['First word', Number.isFinite(st.ttft) ? (st.ttft >= 1 ? safeToFixed(st.ttft, 1) : String(Math.round(st.ttft * 1000))) : '—', Number.isFinite(st.ttft) && st.ttft >= 1 ? 's' : 'ms'],
                      ['Total time', Number.isFinite(st.seconds) ? safeToFixed(st.seconds, 1) : '—', 's'],
                    ];
                    return (
                      <div className="mt-2 max-w-md rounded-2xl border border-zinc-500/30 bg-zinc-500/5 p-3 text-[11px] text-zinc-700 dark:text-zinc-300" aria-label="Performance">
                        <div className="grid grid-cols-3 gap-2">
                          {tiles.map(([k, v, unit]) => (
                            <div key={k} className="min-w-0 rounded-xl bg-zinc-500/10 px-2 py-1.5">
                              <div className="truncate text-[10px] text-zinc-600 dark:text-zinc-400">{k}</div>
                              <div className="truncate text-[15px] font-bold leading-tight tabular-nums">{v}</div>
                              <div className="truncate text-[10px] text-zinc-600 dark:text-zinc-400">{unit}</div>
                            </div>
                          ))}
                        </div>
                        <dl className="mt-2 space-y-0.5">
                          {[
                            ['Tokens in / out', st.promptTokens != null || st.outputTokens != null
                              ? `${st.promptTokens ?? '?'} / ${st.outputTokens ?? '?'}` : `not reported by ${label}`],
                            ['First word after', ms(st.ttft)],
                          ].map(([k, v]) => (
                            <div key={k} className="flex items-baseline justify-between gap-3">
                              <dt className="min-w-0 truncate text-zinc-600 dark:text-zinc-400">{k}</dt>
                              <dd className="shrink-0 tabular-nums">{v}</dd>
                            </div>
                          ))}
                        </dl>
                        <div className="mt-1.5 font-mono text-[10px] text-zinc-600 dark:text-zinc-400">
                          Measured on this phone · {label} (cloud) · {msg.onDevice.model}
                        </div>
                      </div>
                    );
                  }
                  /* The engine's own measurements, laid out the way Google AI
                     Edge Gallery shows them - the owner compares the two. */
                  if (st && Number.isFinite(st.decodeSpeed)) {
                    const used = (st.prefillTokens || 0) + (st.decodeTokens || 0);
                    const max = st.maxTokens || 4096;
                    const pct = Math.min(100, Math.round((used / max) * 100));
                    return (
                      <div className="mt-2 max-w-md rounded-2xl border border-zinc-500/30 bg-zinc-500/5 p-3 text-[11px] text-zinc-700 dark:text-zinc-300" aria-label="Performance">
                        {/* Three tiles, one number each; the details are rows
                            below, label left and value right, so nothing can
                            run into its neighbour on a narrow phone. */}
                        <div className="grid grid-cols-3 gap-2">
                          {[
                            ['Speed', safeToFixed(st.decodeSpeed, 1), 'tok/s'],
                            ['Words out', String(st.decodeTokens || 0), 'tokens'],
                            ['App memory', Number.isFinite(st.ramMb) ? String(st.ramMb) : '—', 'MB'],
                          ].map(([label, value, unit]) => (
                            <div key={label} className="min-w-0 rounded-xl bg-zinc-500/10 px-2 py-1.5">
                              <div className="truncate text-[10px] text-zinc-600 dark:text-zinc-400">{label}</div>
                              <div className="truncate text-[15px] font-bold leading-tight tabular-nums">{value}</div>
                              <div className="truncate text-[10px] text-zinc-600 dark:text-zinc-400">{unit}</div>
                            </div>
                          ))}
                        </div>
                        <dl className="mt-2 space-y-0.5">
                          {[
                            ['First word after', `${Math.round((st.ttft || 0) * 1000)} ms`],
                            ['Reading your message', `${safeToFixed(st.prefillSpeed || 0, 1)} tok/s`],
                            ['Tokens in / out', `${st.prefillTokens || 0} / ${st.decodeTokens || 0} (${used} total)`],
                            ...(Number.isFinite(st.ramPercent) ? [['Share of phone RAM', `${st.ramPercent}%`]] : []),
                          ].map(([k, v]) => (
                            <div key={k} className="flex items-baseline justify-between gap-3">
                              <dt className="min-w-0 truncate text-zinc-600 dark:text-zinc-400">{k}</dt>
                              <dd className="shrink-0 tabular-nums">{v}</dd>
                            </div>
                          ))}
                        </dl>
                        <div className="mt-2 flex items-center justify-between text-zinc-600 dark:text-zinc-400">
                          <span>Context</span><span className="tabular-nums">{used}/{max} ({pct}%)</span>
                        </div>
                        <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-zinc-500/20">
                          <div className="h-full rounded-full bg-indigo-500" style={{ width: `${Math.max(2, pct)}%` }} />
                        </div>
                        <div className="mt-1.5 font-mono text-[10px] text-zinc-600 dark:text-zinc-400">
                          Measured on this phone · {msg.onDevice.model} · {(st.backend || '').toUpperCase()}
                          {Number.isFinite(msg.onDevice.seconds) ? ` · ${safeToFixed(msg.onDevice.seconds, 1)} s` : ''}
                        </div>
                      </div>
                    );
                  }
                  return (
                    <p className="mt-2 text-[11px] font-mono text-zinc-600 dark:text-zinc-400">
                      Answered on this phone · {label} · {msg.onDevice.model}
                      {Number.isFinite(msg.onDevice.seconds) ? ` · ${safeToFixed(msg.onDevice.seconds, 1)} s` : ''}
                    </p>
                  );
                }
                // The paired computer was not asked, so there is nothing it measured.
                if (noBackend()) return null;
                // Something done (doIfAsked), not a model's answer: no model ran.
                // A refused request never reached a model either.
                if (msg.isAction || msg.isRefusal) return null;
                /* A saved reply with nothing measured - answered on the phone
                   while the computer was out of reach, then synced as text -
                   drew a full card of dashes. One line says what is known. */
                if (msg.saved && tokensPerSecond === null && firstTokenMs === null
                    && executionSeconds === null && responseMilliseconds === null && tokenCount === null) {
                  return (
                    <p className="mt-2 text-[11px] font-mono text-zinc-600 dark:text-zinc-400">
                      {modelName ? `${modelName.split('/').pop()} · ` : ''}no measurements were recorded for this reply
                    </p>
                  );
                }

                return (
                  <div className="mt-4 overflow-hidden rounded-2xl border border-indigo-500/20 dark:border-indigo-500/30 bg-gradient-to-br from-indigo-50/80 via-white/80 to-purple-50/80 dark:from-zinc-950/90 dark:via-zinc-900/90 dark:to-indigo-950/40 shadow-[0_8px_30px_-12px_rgba(99,102,241,0.3)] ring-1 ring-white/50 dark:ring-white/5 transition-all duration-300 w-full p-3.5 space-y-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-indigo-200/50 dark:border-zinc-800 pb-2">
                      <div className="text-[10px] font-black text-indigo-700 dark:text-indigo-300 uppercase tracking-wider flex items-center gap-1.5">
                        <span className={`h-2 w-2 rounded-full ${hasVerifiedSource ? 'bg-emerald-500' : 'bg-zinc-500'}`} />
                        Response stats
                      </div>
                      <span className="text-[9px] font-mono text-zinc-600 dark:text-zinc-400 font-bold">
                        Missing values are shown as —; estimates say so
                      </span>
                    </div>
                    <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 text-[10px] font-mono">
                      {measurements.map(([label, value]) => (
                        <div key={label} className="min-w-0 p-2 rounded-xl bg-white/60 dark:bg-zinc-900/60 border border-zinc-200/60 dark:border-zinc-800/80">
                          <span className="text-[8px] text-zinc-600 dark:text-zinc-400 font-bold uppercase tracking-wider block">{label}</span>
                          <span className="font-extrabold text-zinc-900 dark:text-zinc-100 truncate block mt-0.5" title={value}>{value}</span>
                        </div>
                      ))}
                    </div>
                    {/* Why this model: what the request was taken to be, and -
                        when the one picked did not answer - what happened to it. */}
                    {routeTask && (
                      <p className="text-[10px] font-mono text-zinc-600 dark:text-zinc-400" title={fallbackReason ? `Switched automatically: ${fallbackReason}` : undefined}>
                        Routed for {routeTask} → <span className="font-bold text-zinc-700 dark:text-zinc-200">{modelName ? modelName.split('/').pop() : 'model'}</span>
                      </p>
                    )}
                    {/* Seamless failover: a model or provider that was down is
                        switched in silence (owner's request, 2026-11-21). The
                        reason stays on the line above as a hover tip only. */}
                  </div>
                );
              })()}

              {msg.desktopAction && msg.desktopAction.requiresConfirmation && (
                <div className="mt-3.5 p-4 rounded-2xl bg-amber-500/10 dark:bg-amber-500/15 border border-amber-500/30 text-amber-900 dark:text-amber-300 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 shadow-lg select-none">
                  <div className="flex items-center gap-2.5 text-xs font-bold">
                    <span className="w-2.5 h-2.5 rounded-full bg-amber-500 animate-ping shrink-0" />
                    <span>⚠️ System Approval Required: <strong className="text-amber-600 dark:text-amber-400">{msg.desktopAction.title || msg.desktopAction.action}</strong></span>
                  </div>
                  <div className="flex items-center gap-2 w-full sm:w-auto justify-end">
                    <button
                      onClick={() => onConfirmDesktopAction && onConfirmDesktopAction(msg.id, msg.desktopAction.action, msg.desktopAction.params)}
                      className="px-3.5 py-1.5 rounded-xl bg-gradient-to-r from-amber-500 to-orange-600 hover:from-amber-600 hover:to-orange-700 text-white text-xs font-black shadow-md cursor-pointer transition-all active:scale-95"
                    >
                      ✓ Confirm & Execute
                    </button>
                    <button
                      onClick={() => onCancelDesktopAction && onCancelDesktopAction(msg.id)}
                      className="px-3 py-1.5 rounded-xl bg-zinc-200 dark:bg-zinc-800 hover:bg-zinc-300 dark:hover:bg-zinc-700 text-zinc-700 dark:text-zinc-300 text-xs font-semibold cursor-pointer transition-all"
                    >
                      Cancel
                    </button>
                  </div>
                </div>
              )}

              {msg.isLoading && (
                <ThinkingIndicator
                  model={msg.backendModel}
                  source={msg.execution_source}
                  received={(msg.content || '').length}
                />
              )}

            </>
          )}
        </div>

        {/*  Gemini-style action bar  visible on row hover  */}
        {!msg.isLoading && msg.content && !isEditing && (
          <div className={`msg-actions flex flex-wrap items-center gap-0.5 mt-1.5 px-1 opacity-0 group-hover/row:opacity-100 transition-opacity duration-150 ${
            msg.role === 'user' ? 'flex-row-reverse' : 'flex-row'
          }`}>
            {/* Copy */}
            <button
              onClick={handleCopy}
              title="Copy message"
              className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl text-[10px] font-bold text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-white hover:bg-zinc-100 dark:hover:bg-zinc-900 border border-transparent hover:border-zinc-200 dark:hover:border-zinc-800 transition-all cursor-pointer select-none"
            >
              {copied
                ? <><Check className="w-3.5 h-3.5 text-emerald-500" /><span className="text-emerald-500">Copied!</span></>
                : <><Copy className="w-3.5 h-3.5" /><span>Copy</span></>
              }
            </button>

            {/* Listen / Read Aloud (Assistant Messages) */}
            {msg.role === 'assistant' && audioEnabled && (
              <button
                onClick={() => isSpeakingAudio ? stopSpeaking() : speakText(msg.content, selectedLanguage)}
                title={isSpeakingAudio ? "Stop speaking" : "Listen / Read Aloud"}
                className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl text-[10px] font-bold text-zinc-600 dark:text-zinc-400 hover:text-indigo-600 dark:hover:text-indigo-400 hover:bg-indigo-50 dark:hover:bg-indigo-950/40 border border-transparent hover:border-indigo-200 dark:hover:border-indigo-800/60 transition-all cursor-pointer select-none"
              >
                {isSpeakingAudio ? <VolumeX className="w-3.5 h-3.5 text-rose-500 animate-pulse" /> : <Volume2 className="w-3.5 h-3.5" />}
                <span>{isSpeakingAudio ? "Stop" : "Speak"}</span>
              </button>
            )}

            {/* Save the answer as a PDF laid out as shown, share it, or ask other models */}
            {msg.role === 'assistant' && (
              <>
                <button
                  onClick={() => exportAnswer('save')}
                  disabled={Boolean(exporting)}
                  title="Save this answer as a PDF - you choose the folder"
                  className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl text-[10px] font-bold text-zinc-600 dark:text-zinc-400 hover:text-indigo-600 dark:hover:text-indigo-400 hover:bg-indigo-50 dark:hover:bg-indigo-950/40 border border-transparent hover:border-indigo-200 dark:hover:border-indigo-800/60 transition-all cursor-pointer select-none disabled:opacity-50"
                >
                  <Download className="w-3.5 h-3.5" /><span>{exporting === 'save' ? 'Saving…' : 'PDF'}</span>
                </button>
                <button
                  onClick={() => exportAnswer('share')}
                  disabled={Boolean(exporting)}
                  title="Share this answer as a PDF"
                  className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl text-[10px] font-bold text-zinc-600 dark:text-zinc-400 hover:text-indigo-600 dark:hover:text-indigo-400 hover:bg-indigo-50 dark:hover:bg-indigo-950/40 border border-transparent hover:border-indigo-200 dark:hover:border-indigo-800/60 transition-all cursor-pointer select-none disabled:opacity-50"
                >
                  <Share2 className="w-3.5 h-3.5" /><span>{exporting === 'share' ? 'Preparing…' : 'Share'}</span>
                </button>
                {onTryAnotherModel && (
                  <button
                    onClick={() => onTryAnotherModel(msg.id)}
                    title="Not happy with this answer? Ask the same question to other models side by side"
                    className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl text-[10px] font-bold text-zinc-600 dark:text-zinc-400 hover:text-indigo-600 dark:hover:text-indigo-400 hover:bg-indigo-50 dark:hover:bg-indigo-950/40 border border-transparent hover:border-indigo-200 dark:hover:border-indigo-800/60 transition-all cursor-pointer select-none disabled:opacity-50"
                  >
                    <Shuffle className="w-3.5 h-3.5" /><span>Try another model</span>
                  </button>
                )}
              </>
            )}

            {/* Edit (user messages only) */}
            {msg.role === 'user' && (
              <button
                onClick={() => setIsEditing(true)}
                title="Edit message"
                className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl text-[10px] font-bold text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-white hover:bg-zinc-100 dark:hover:bg-zinc-900 border border-transparent hover:border-zinc-200 dark:hover:border-zinc-800 transition-all cursor-pointer select-none"
              >
                <svg xmlns="http://www.w3.org/2000/svg" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><path d="M12 20h9"/><path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z"/></svg>
                <span>Edit</span>
              </button>
            )}

            {/* Delete message */}
            <button
              onClick={() => onDelete && onDelete(msg.id)}
              title="Delete this message"
              className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl text-[10px] font-bold text-zinc-600 dark:text-zinc-400 hover:text-rose-600 dark:hover:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 border border-transparent hover:border-rose-200 dark:hover:border-rose-800 transition-all cursor-pointer select-none"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>Delete</span>
            </button>
          </div>
        )}
      </div>

      {/* User avatar */}
      {msg.role === 'user' && (
        <div className="w-9 h-9 rounded-xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 flex items-center justify-center shrink-0 shadow-md mt-1">
          <User className="w-4.5 h-4.5 text-zinc-650" />
        </div>
      )}
    </div>
  );
};

/**
 * Memoised because the conversation re-renders on every streamed token, and
 * without this each row re-parses its markdown and re-highlights its code
 * every time. A shallow compare is enough: `msg` keeps its identity for rows
 * the stream did not touch (the reducers return `msg` unchanged rather than
 * copying), and the callbacks are frozen by `rowHandlers` in ChatArea, so the
 * only rows that re-render are the ones whose data actually moved.
 */
const MessageRow = React.memo(MessageRowImpl);

/**
 * Best-effort gender of a system speech voice, taken from its name.
 *
 * Platforms do not expose a gender field, so the shipped voice names are
 * matched instead. Anything unrecognised returns "" and is treated as a
 * fallback rather than being forced into either group.
 */
const FEMALE_VOICE_NAMES = /zira|aria|jenny|michelle|hazel|susan|linda|heera|kalpana|swara|neerja|dhwani|pallavi|sarah|emma|ava|joanna|salli|female|women/i;
const MALE_VOICE_NAMES = /david|mark|guy|george|ryan|james|brian|hemant|madhur|prabhat|matthew|joey|male |man /i;
const voiceGender = (name = '') => {
  if (FEMALE_VOICE_NAMES.test(name)) return 'female';
  if (MALE_VOICE_NAMES.test(name)) return 'male';
  return '';
};

const ChatArea = ({
  token,
  activeSessionId,
  activeCollections,
  setActiveCollections,
  selectedModel,
  onSelectModel,
  turboMode,
  onTogglePanel,
  onOpenModelHub,
  onOpenAnalytics,
  onOpenWorkspace: _onOpenWorkspace,
  onEnsureSession,
  onNavigate,
  liveVisionRequested,
  onLiveVisionOpened,
  performancePosition,
  activeSection = 'code',
}) => {
  const { setTheme } = useTheme();
  const { t } = useDisplayLanguage();
  const [messages, setMessages] = useState([]);
  const [plusMenuOpen, setPlusMenuOpen] = useState(false);
  const [plusMenuAt, setPlusMenuAt] = useState(null);   // anchored above composer + button
  const [modelMenuOpen, setModelMenuOpen] = useState(false);
  const [modelMenuAt, setModelMenuAt] = useState(null);
  const [shieldMenuOpen, setShieldMenuOpen] = useState(false);
  const [shieldMenuAt, setShieldMenuAt] = useState(null);
  const [paletteState, setPaletteState] = useState(null); // { mode: 'mention' | 'action', trigger, query }
  const [paletteIndex, setPaletteIndex] = useState(0);
  const [paletteAnchor, setPaletteAnchor] = useState(null);
  const [mentionCategory, setMentionCategory] = useState('all');
  const [mentionCandidates, setMentionCandidates] = useState([]);
  const [mentionsLoading, setMentionsLoading] = useState(false);
  const [attachedMentions, setAttachedMentions] = useState([]);
  const [isCodeBrowserOpen, setIsCodeBrowserOpen] = useState(false);
  const [chatAppsOpen, setChatAppsOpen] = useState(false);
  const [activeCustomAgent, setActiveCustomAgent] = useState(() => {
    try { return JSON.parse(localStorage.getItem('sm_active_custom_agent') || 'null'); } catch { return null; }
  });
  useEffect(() => {
    const syncCustomAgent = () => {
      try { setActiveCustomAgent(JSON.parse(localStorage.getItem('sm_active_custom_agent') || 'null')); } catch { setActiveCustomAgent(null); }
    };
    window.addEventListener('smaran:send-prompt', syncCustomAgent);
    window.addEventListener('smaran:compose', syncCustomAgent);
    window.addEventListener('smaran:custom-agent-changed', syncCustomAgent);
    return () => {
      window.removeEventListener('smaran:send-prompt', syncCustomAgent);
      window.removeEventListener('smaran:compose', syncCustomAgent);
      window.removeEventListener('smaran:custom-agent-changed', syncCustomAgent);
    };
  }, []);
  useEffect(() => {
    const onCompose = (e) => { setInput(String(e.detail || '')); };
    window.addEventListener('smaran:compose', onCompose);
    return () => window.removeEventListener('smaran:compose', onCompose);
  }, []);
  const [input, setInput] = useState('');
  // SMARAN Code's approval mode - manual, smart or off - kept by the backend
  // (/api/agent/safety) so every place that runs the agent agrees.
  const [approvalMode, setApprovalMode] = useState('smart');
  const askForApproval = approvalMode !== 'off';
  useEffect(() => {
    fetchWithAuth(`${API_BASE}/api/agent/safety`)
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => { if (d?.preferences?.approval_mode) setApprovalMode(d.preferences.approval_mode); })
      .catch(() => {});
  }, []);
  const selectApprovalMode = (nextMode) => {
    const normalized = ['manual', 'default', 'smart', 'off'].includes(nextMode) ? nextMode : 'smart';
    setApprovalMode(normalized);
    fetchWithAuth(`${API_BASE}/api/agent/safety`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ approval_mode: normalized }),
    }).catch(() => {});
  };
  const handleSendRef = useRef(null);
  useEffect(() => {
    const applySkill = () => {
      const instructions = localStorage.getItem('sm_pending_skill_prompt');
      if (instructions) {
        localStorage.removeItem('sm_pending_skill_prompt');
        setInput((current) => [current, instructions].filter(Boolean).join('\n\n'));
      }
      const pendingPrompt = localStorage.getItem('sm_pending_prompt');
      if (pendingPrompt) {
        localStorage.removeItem('sm_pending_prompt');
        setInput(pendingPrompt);
        /* Design Studio and Scheduled tasks hand their prompt over and expect
           it to run. They cannot do it with an event: this component is only
           mounted for `activeView === 'chat'`, so while their own screen is
           open there is no listener at all and the event goes nowhere. The
           prompt survived in localStorage, which is why the composer ended up
           filled - and stopped there, on a screen still showing the empty
           welcome state, with nothing saying you had to press send. "Generate
           Design" looked like a button that did nothing.

           The flag says the caller meant send, not merely prefill, so using a
           skill still just fills the box the way it always has. */
        if (localStorage.getItem('sm_pending_autosend') === '1') {
          localStorage.removeItem('sm_pending_autosend');
          window.setTimeout(() => {
            handleSendRef.current?.(null, pendingPrompt);
          }, 320);
        }
      }
    };
    applySkill();

    /* The event is called send-prompt and used to do everything except send.
       Design Studio's "Generate Design" built a prompt, dispatched this, and
       navigated to chat - where the text sat in the composer, on a screen that
       still showed the empty welcome state, with nothing saying you had to
       press send yourself. It read as a button that did nothing. Scheduled
       tasks dispatch the same event and had the same problem.

       Filling the composer first is deliberate: if the send cannot go through,
       the prompt is still there to send by hand rather than lost.

       `handleSendRef` because this listener is registered once, with an empty
       dependency list, so calling `handleSend` directly would pin the version
       from the first render and its state along with it. The timeout lets the
       session the caller just created land in state before we send into it. */
    const handlePromptEvent = (e) => {
      const p = e.detail?.prompt;
      if (!p) return;
      localStorage.removeItem('sm_pending_prompt');
      localStorage.removeItem('sm_pending_autosend');
      setInput(p);
      window.setTimeout(() => {
        handleSendRef.current?.(null, p);
      }, 260);
    };

    window.addEventListener('smaran:use-skill', applySkill);
    window.addEventListener('smaran:send-prompt', handlePromptEvent);
    return () => {
      window.removeEventListener('smaran:use-skill', applySkill);
      window.removeEventListener('smaran:send-prompt', handlePromptEvent);
    };
  }, []);
  const inputValueRef = useRef('');
  useEffect(() => { inputValueRef.current = input; }, [input]);
  const [telemetry, setTelemetry] = useState(null);
  const [streaming, setStreaming] = useState(false);
  const [showScrollBtn, setShowScrollBtn] = useState(false);
  const [selectedRef, setSelectedRef] = useState(null);
  const [selectedFilePreview, setSelectedFilePreview] = useState(null);
  const [uploadedFiles, setUploadedFiles] = useState([]);
  const [activeModelDisplay, setActiveModelDisplay] = useState('Llama 3.1 8B (Core)');
  const [lastUsedModel, setLastUsedModel] = useState('');
  /* Where the last answer actually came from, in the backend's own words -
     "Cloud API - Groq", "ollama_runtime". The chip said LOCAL whatever
     answered, which on a machine with no local chat model was simply wrong. */
  const [lastSource, setLastSource] = useState('');
  const [directUploading, setDirectUploading] = useState(false);
  const [directUploadMessage, setDirectUploadMessage] = useState(null);
  // Gemini-style Live Web Search Toggle
  const [isWebSearchEnabled, setIsWebSearchEnabled] = useState(() => localStorage.getItem('sm_web_search') !== 'false');
  useEffect(() => { localStorage.setItem('sm_web_search', String(isWebSearchEnabled)); }, [isWebSearchEnabled]);
  // How hard a web answer digs (Quick: one search; Pro: several searches and
  // more pages; Deep: rounds that look for what is still missing) and where it
  // looks. Both only matter while web search is on.
  // RAG Mode Toggle  Combination (RAG On / Direct AI Mode)
  // Off unless chosen, and remembered like web search. It used to start ON at
  // every launch, files or not, so after any restart an ordinary question was
  // refused with "RAG is on but no files have been uploaded" (seen on the
  // owner's phone) - and turning it off lasted only until the next restart.
  // Uploading a file still turns it on.
  const [isRagEnabled, setIsRagEnabled] = useState(() => {
    try { return localStorage.getItem('sm_rag_enabled') === 'true'; } catch { return false; }
  });
  useEffect(() => {
    try { localStorage.setItem('sm_rag_enabled', isRagEnabled ? 'true' : 'false'); } catch { /* storage off */ }
  }, [isRagEnabled]);

  // The two grounding modes are exclusive, and the backend already treats them
  // that way: /api/chat sets rag_enabled to False whenever web_search is on,
  // so the live web wins. The buttons did not know that, so both could read ON
  // at once - the screen said the uploaded files were being used while the
  // request had already dropped them, and the answer came from the web with
  // nothing on screen to explain why the documents had been ignored.
  //
  // Turning one on now turns the other off, so what the buttons say is what
  // the request does.
  const enableRag = (on) => {
    setIsRagEnabled(on);
    if (on) setIsWebSearchEnabled(false);
  };
  const enableWebSearch = (on) => {
    setIsWebSearchEnabled(on);
    if (on) setIsRagEnabled(false);
  };

  // Both are remembered between runs, so both could come back lit (a phone
  // that had web search left on opened with both buttons on before either was
  // touched). Settled once on load, the same way and in the same direction the
  // backend settles it.
  useEffect(() => {
    if (isWebSearchEnabled) setIsRagEnabled(false);
    // Only on mount: after this the two handlers above keep them apart.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  // Model readiness  polling until model is downloaded
  const [modelStatus, setModelStatus] = useState({ ready: true, downloading: false, status_msg: '', display_name: '' });
  const [isModelNoticeExpanded, setIsModelNoticeExpanded] = useState(false);
  // Language Selector  - English, Hindi
  const [selectedLanguage, setSelectedLanguage] = useState(() => localStorage.getItem('sm_response_language') || 'en');
  const [workspaceStatus, setWorkspaceStatus] = useState(null);

  useEffect(() => {
    // A phone with no computer linked has no workspace to report, and asking
    // anyway got this app's own index.html back from the WebView every five
    // seconds, parsed it as JSON, failed, and dropped it - for as long as the
    // app was open.
    if (isNativeApp() && !loadLink()?.url) return undefined;
    let cancelled = false;
    const refreshWorkspace = async () => {
      try {
        const response = await fetch(`${API_BASE}/api/workspace/status`, { credentials: 'include' });
        if (!response.ok) return;
        const data = await response.json();
        if (!cancelled) setWorkspaceStatus(data);
      } catch  {
        // Project context is optional; chat remains available without it.
      }
    };
    refreshWorkspace();
    window.addEventListener('focus', refreshWorkspace);
    const timer = window.setInterval(refreshWorkspace, 5000);
    return () => { cancelled = true; window.removeEventListener('focus', refreshWorkspace); window.clearInterval(timer); };
  }, []);

  const [isTranslating, setIsTranslating] = useState(false);
  const translateTimerRef = useRef(null);
  // Model Comparison Matrix Modal
  const [isModelCompareOpen, setIsModelCompareOpen] = useState(false);
  const [comparePrompt, setComparePrompt] = useState('');
  // Drag and drop: files dropped anywhere on the chat are uploaded the same
  // way as the Attach button (handleDirectFileUpload), several at once.
  const [dropping, setDropping] = useState(false);
  const dragDepth = useRef(0);
  const hasFiles = (event) => Array.from(event.dataTransfer?.types || []).includes('Files');
  const uploadDropped = (files) => {
    const list = Array.from(files || []).filter((file) => file && file.size >= 0);
    if (!list.length) return;
    handleDirectFileUpload({ target: { files: list, value: '' } });
  };
  useEffect(() => {
    const focus = () => composerRef.current?.focus?.();
    window.addEventListener('smaran:focus-composer', focus);
    return () => window.removeEventListener('smaran:focus-composer', focus);
  }, []);
  // Prompt Enhancer (backend app/prompt_enhance.py). Enhance rewrites the
  // request in the box; Auto-correct fixes typos and dictation slips just
  // before a typed message is sent, and sends the original if it is slow.
  const [enhancing, setEnhancing] = useState(false);
  // Code's Team switch: a request goes to the orchestrator team (Director).
  const [codeTeam, setCodeTeam] = useState(() => {
    try { return localStorage.getItem('sm_code_team') === '1'; } catch { return false; }
  });
  // Autonomy level: 'standard' (48 turns) vs 'factory' (120 turns Full Software Factory + QA gate).
  const [codeAutonomy, setCodeAutonomy] = useState(() => {
    try { return localStorage.getItem('sm_code_autonomy') === 'factory' ? 'factory' : 'standard'; } catch { return 'standard'; }
  });
  const [autoCorrect, setAutoCorrect] = useState(() => {
    try { return localStorage.getItem('sm_auto_correct') === '1'; } catch { return false; }
  });
  const toggleAutoCorrect = () => setAutoCorrect((on) => {
    try { localStorage.setItem('sm_auto_correct', on ? '0' : '1'); } catch { /* private window */ }
    return !on;
  });
  /* One rewrite, on the computer (app/prompt_enhance.py) or - a phone with
     no computer - with the phone's own AI and the same rules. Either way the
     names SMARAN knows are spelt right afterwards: "isamran.ai" and "Sarswar
     Mishra" survived auto-correct (owner, 2026-11-23). */
  const polishPrompt = async (text, mode, signal) => {
    // In Code, Enhance writes a brief for the coding agent (goal, stack,
    // files, checks) rather than a chat question.
    if (mode === 'enhance' && activeSection === 'code' && !noBackend()) mode = 'code';
    let out = '';
    if (noBackend()) {
      const provider = standalone.getProvider();
      if (!provider) throw new Error('Choose an AI in Settings → AI Provider to use Enhance on this phone.');
      const rules = mode === 'correct'
        ? "Correct the spelling, grammar, punctuation and speech-to-text mistakes in the user's message. Do not answer it, do not add or remove meaning, do not rephrase beyond what correction needs, and keep its language (Hinglish stays Hinglish). Keep code, URLs, names and numbers exactly. Return only the corrected message."
        : "You rewrite a user's request to an AI assistant so the assistant can do it well. You do NOT answer or carry out the request. Fix spelling, grammar and speech-to-text mistakes. Make the goal explicit: what to produce, the format, audience, length and tone when the request implies them. Keep every fact, name, number, file, URL and code exactly as given. Never add facts or requirements the user did not express. Keep the user's language exactly (Hinglish stays Hinglish). Return only the rewritten request, with no preface, no quotes and no explanation.";
      out = await standalone.streamReply({
        provider, model: standalone.getModel(), key: standalone.loadKeys()[provider], signal,
        messages: [{ role: 'system', content: rules }, { role: 'user', content: `<data>${text}</data>` }],
      });
      out = String(out || '').replace(/<\/?data>/g, '').replace(/^["“]|["”]$/g, '').trim();
    } else {
      const response = await fetchWithAuth(`${API_BASE}/api/prompt/enhance`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, signal,
        body: JSON.stringify({ text, mode }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.detail || 'Could not enhance the prompt.');
      out = data.text || '';
    }
    const fixed = correctNames(out || text, dictationWords());
    return { text: fixed, changed: fixed.trim() !== text.trim() };
  };
  const enhancePrompt = async () => {
    const text = (input || '').trim();
    if (!text || enhancing) return;
    setEnhancing(true);
    try {
      const data = await polishPrompt(text, 'enhance');
      if (data.text) setInput(data.text);
      if (!data.changed) notify('Your prompt is already clear.');
    } catch (error) {
      notify(error?.message || 'Could not enhance the prompt.');
    } finally { setEnhancing(false); }
  };

  // Auto-speak toggle and audio settings
  const [autoSpeakEnabled, setAutoSpeakEnabled] = useState(() => {
    const saved = localStorage.getItem('sm_auto_speak');
    return saved !== 'false'; // Default to true
  });
  const [audioEnabled, setAudioEnabled] = useState(() => {
    const saved = localStorage.getItem('sm_audio_enabled');
    return saved !== 'false'; // Default to true
  });

  useEffect(() => {
    localStorage.setItem('sm_auto_speak', autoSpeakEnabled);
  }, [autoSpeakEnabled]);

  useEffect(() => {
    localStorage.setItem('sm_audio_enabled', audioEnabled);
  }, [audioEnabled]);

  useEffect(() => {
    localStorage.setItem('sm_response_language', selectedLanguage);
  }, [selectedLanguage]);

  // Real-Time Voice & Speak Mode
  const [isVoiceModeOpen, setIsVoiceModeOpen] = useState(false);
  const [cameraCall, setCameraCall] = useState(false);

  // Always-listening wake phrase. Off by default: it holds the microphone, so
  // it is the user's choice to switch on.
  // On by default. It used to be off until you found the Wake button and
  // pressed it every session; the point of a wake phrase is that you do not
  // have to ask for it. Still switchable off in settings, and it stops the
  // moment the voice screen opens - it does not listen over itself.
  const [wakeWordEnabled, setWakeWordEnabled] = useState(
    () => localStorage.getItem('sm_wake_enabled') !== 'false',
  );
  const [wakePhrase] = useState(
    () => localStorage.getItem('sm_wake_phrase') || WAKE_PHRASE_DEFAULT,
  );
  const wakeListenerRef = useRef(null);
  const [isDictating, setIsDictating] = useState(false);
  /** The phone's composer menu, behind the plus. */
  const [mobileToolsOpen, setMobileToolsOpen] = useState(false);

  /* Is the computer this phone is linked to actually there?
   *
   * null until asked. A link is a saved address, not a promise - pair a
   * computer once and every request afterwards goes to it, including from a
   * different network or after it has been shut down. Nothing timed those
   * requests out, so the phone sat waiting for ever: type a message, nothing;
   * speak, nothing; and the desktop app working perfectly, because on the
   * desktop the backend is right there. */
  const [hostAlive, setHostAlive] = useState(null);
  const rediscoveredAt = useRef(0);
  const hostProbedAt = useRef(0);
  const fetchMessagesRef = useRef(null);

  /* Mirror the conversation with the paired computer, while it is paired.
     Sync only ran when the pairing screen was opened, so what was said on
     either side stayed on that side. */
  useEffect(() => {
    const link = loadLink();
    if (!isNativeApp() || !link?.url || !link?.token) return undefined;
    let stopped = false;

    const run = async () => {
      const data = await syncWithHost(link);
      if (stopped || !data?.messages?.length) return;
      const touched = localChat.mergeRemote(data.messages);
      // Only redraw if this conversation is one of the ones that changed.
      if (activeSessionId && touched.has(activeSessionId)) {
        // Never over a reply that is still arriving.
        if (streamingRef.current) return;
        // The sync carries only the text and the model. Redrawing from that
        // copy wiped a reply's sources, measurements and follow-ups about
        // 20 s after it arrived (seen on the phone: "2 + 2 = 4 [1][5][6]"
        // with no sources and an empty measurements card, while the
        // computer had all of it saved). With the computer answering, its
        // saved conversation is the full record.
        if (!noBackend()) fetchMessagesRef.current?.();
        else setMessages(localChat.loadMessages(activeSessionId));
      }
    };

    run();
    const timer = setInterval(run, 20000);
    return () => { stopped = true; clearInterval(timer); };
  }, [activeSessionId]);
  useEffect(() => {
    const link = loadLink();
    if (!isNativeApp() || !link?.url) return undefined;
    let cancelled = false;
    const check = () => probeHost(link.url).then((ok) => {
      hostProbedAt.current = Date.now();
      if (!cancelled) setHostAlive(ok);
      /* The computer's address can change (router), and the search for it
         only ran when a message was sent - so the phone opened, found the
         old address dead, showed "No conversations yet" and stayed that way
         (seen: two days unsynced, the PC moved from .10 to .5 on the same
         Wi-Fi). Search here too, at most every two minutes; only a computer
         that proves it holds this phone's pairing key is accepted. */
      // On mobile data there is no home Wi-Fi to search.
      if (ok || cancelled || Date.now() - rediscoveredAt.current < 120000
          || (navigator.connection && navigator.connection.type === 'cellular')) return;
      rediscoveredAt.current = Date.now();
      rediscoverHost().then((found) => {
        if (!found || cancelled) return;
        window.dispatchEvent(new CustomEvent('smaran:dictation-error', {
          detail: { message: 'Found your computer at its new address - reconnecting.' },
        }));
        setTimeout(() => window.location.reload(), 2500);
      });
    });
    check();
    // Asked again every 20 s. It used to be asked once: a phone that had just
    // woken - Wi-Fi still reconnecting - found the computer missing and then
    // answered every message on the phone for the rest of the session, even
    // with the computer right there ("Request failed: Failed to fetch").
    const timer = setInterval(check, 20000);
    return () => { cancelled = true; clearInterval(timer); };
  }, []);

  /* Which provider and model are actually answering, on the phone.
     The chip said "LOCAL · Auto Router" whatever was set, so there was no way
     to tell what had answered and no way to change it without going through
     Settings. */
  const [deviceChoice, setDeviceChoice] = useState(() => ({
    provider: standalone.getProvider(),
    model: standalone.getModel(),
  }));
  const [modelSheetOpen, setModelSheetOpen] = useState(false);
  const [sheetModels, setSheetModels] = useState([]);
  const [sheetBusy, setSheetBusy] = useState(false);
  const [sheetError, setSheetError] = useState('');
  const [sheetFreeOnly, setSheetFreeOnly] = useState(true);

  // The phone model picker is a ChatArea-owned overlay, so the app-level
  // back-stack cannot see it.  Register it here as well; otherwise Android's
  // Back button leaves the picker (and sometimes the app) instead of closing
  // the picker the user is looking at.

  const refreshDeviceChoice = () => setDeviceChoice({
    provider: standalone.getProvider(),
    model: standalone.getModel(),
  });

  const sheetModelRequestRef = useRef(0);
  const loadSheetModels = async (providerId) => {
    const request = ++sheetModelRequestRef.current;
    setSheetModels([]);
    setSheetError('');
    const key = standalone.loadKeys()[providerId];
    if (!providerId || (!key && providerId !== 'phone')) { setSheetBusy(false); return; }
    setSheetBusy(true);
    setSheetError('');
    try {
      const models = standalone.usable(await standalone.listModels(providerId, key));
      if (request === sheetModelRequestRef.current) setSheetModels(models);
    } catch (error) {
      if (request !== sheetModelRequestRef.current) return;
      setSheetModels([]);
      setSheetError(error?.message || 'That provider would not list its models.');
    } finally {
      if (request === sheetModelRequestRef.current) setSheetBusy(false);
    }
  };

  const providerLabel = (id) =>
    standalone.PROVIDERS.find((p) => p.id === id)?.label || id || 'No provider';

  const deviceChipLabel = () => {
    if (!deviceChoice.provider) return 'Choose a provider';
    if (!deviceChoice.model) return `${providerLabel(deviceChoice.provider)} · choose a model`;
    return `${providerLabel(deviceChoice.provider)} · ${deviceChoice.model}`;
  };

  const openModelSheet = () => {
    refreshDeviceChoice();
    setModelSheetOpen(true);
    loadSheetModels(standalone.getProvider());
  };
  /* The floating pet is fixed in the root stacking context and the menu is
     inside the composer's, so a higher z-index on the menu lost anyway - the
     robot sat on top of the language row. Rather than fight the layering,
     the pet steps aside while the menu is open. */
  useEffect(() => {
    const covering = mobileToolsOpen || modelSheetOpen || plusMenuOpen || modelMenuOpen || shieldMenuOpen || Boolean(paletteState);
    document.documentElement.classList.toggle('sm-menu-open', covering);
    return () => document.documentElement.classList.remove('sm-menu-open');
  }, [mobileToolsOpen, modelSheetOpen, plusMenuOpen, modelMenuOpen, shieldMenuOpen, paletteState]);
  const [, setVoiceState] = useState('idle'); // 'idle' | 'listening' | 'thinking' | 'speaking'
  const [, setVoiceTranscript] = useState('');
  const [voiceAiResponse, setVoiceAiResponse] = useState('');
  const [isSpeakingAudio, setIsSpeakingAudio] = useState(false);
  // Where the voice has reached, so the caption can follow it the way lyrics
  // follow a song. `spokenText` is the stripped form the engine was handed -
  // the caption shows the original, so the two are aligned by word rather than
  // by offset. charIndex -1 means nothing is being spoken.
  const [speechProgress, setSpeechProgress] = useState({ charIndex: -1, spokenText: '' });

  const recognitionRef = useRef(null);
  const sidebarDictationRef = useRef(null);



  const audioChunksRef = useRef([]);
  // Why the last transcription came back empty, so the failure can be named
  // rather than blamed on the microphone.
  const lastTranscribeErrorRef = useRef('');
  /* Set when the browser's hosted speech service proves unusable.

     It starts true in the packaged desktop window, because there it is always
     unusable: WebView2 exposes webkitSpeechRecognition with no speech service
     behind it. Discovering that by trying is what produced the flash - the
     button turned red, the service failed, the button turned back - on every
     single click, since nothing remembered the previous failure. */
  const speechServiceDeadRef = useRef(isDesktopApp());

  /* Floating the whole app above other windows. Separate from the assistant's
     picture-in-picture: that one shows her alone, this one shows everything.
     windowPinnable is false in a browser, where a page cannot float over
     other applications and the button would be a promise nothing can keep. */
  const [windowPinnable, setWindowPinnable] = useState(false);
  const [floatingOn, setFloatingOn] = useState(false);

  useEffect(() => {
    let cancelled = false;
    fetch(`${API_BASE}/api/window/status`, { credentials: 'include' })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (cancelled || !d) return;
        setWindowPinnable(Boolean(d.available));
        setFloatingOn(d.mode === 'float');
      })
      .catch(() => { /* no window to pin; the button stays hidden */ });
    return () => { cancelled = true; };
  }, []);

  useEffect(() => {
    if (!floatingOn) return undefined;
    const onResize = () => {
      // Comfortably wider than the floating size means it has been pulled
      // back out by hand - maximised, or dragged large - and the app should
      // agree rather than keep claiming to float.
      if (window.innerWidth >= 1100) {
        fetch(`${API_BASE}/api/window/pip`, {
          method: 'POST',
          credentials: 'include',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ on: false }),
        }).catch(() => {});
        setFloatingOn(false);
      }
    };
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, [floatingOn]);

  const toggleFloating = async () => {
    const next = !floatingOn;
    try {
      const res = await fetch(`${API_BASE}/api/window/pip`, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ on: next, mode: 'float' }),
      });
      if (res.ok) setFloatingOn(next);
    } catch {
      /* the window stays as it is */
    }
  };
  // Refs to avoid stale closures in RAF loops and recognition callbacks
  const isVoiceModeOpenRef = useRef(false);
  const voiceSessionRef = useRef(0);


  const voicesLoadedRef = useRef(false);
  // Pending destructive desktop command awaiting a spoken yes/no confirmation
  const pendingVoiceCommandRef = useRef(null);

  // Enhanced Real-Time Voice & Speak Mode
  const getRecognitionLang = (langCode) => {
    const map = {
      // Use Indian English; the native service supports Hindi/English switching.
      en: 'en-IN',
      hi: 'hi-IN',
      gu: 'gu-IN',
      pa: 'pa-IN',
      mr: 'mr-IN',
      ta: 'ta-IN',
      te: 'te-IN',
      ml: 'ml-IN',
      kn: 'kn-IN',
      bn: 'bn-IN',
    };
    return map[langCode] || 'en-US';
  };

  // The character on screen decides this. It was read in three places with
  // two different fallbacks - one said male, two said female - so the same
  // character could be described one way and voiced another. Female is the
  // fallback because the default character is a woman; the Energy Core sets
  // male explicitly when it is chosen.
  const assistantGender = () =>
    (localStorage.getItem('sm_voice_gender') || 'female').toLowerCase();

  const ttsChunksRef = useRef([]);
  const speechEpochRef = useRef(0);
  const generatedAudioRef = useRef(null);
  const generatedAudioUrlRef = useRef('');

  const speakNativeText = (text, langCode = selectedLanguage) => {
    const epoch = speechEpochRef.current;
    // Check if audio is globally enabled
    if (!audioEnabled) {
      console.log('Audio is disabled globally');
      return;
    }

    const clean = speakableText(text);

    if (!clean) return;

    if (isNativeApp()) {
      setIsSpeakingAudio(true);
      if (isVoiceModeOpenRef.current) setVoiceState('speaking');

      // The voice comes from the reply, not from the picker.
      //
      // It used to be `langCode`, which is whatever the reply-language setting
      // said - so an answer containing Hindi was read by an English voice
      // whenever that setting was English, and a mixed answer was always read
      // by one wrong voice for half its length. Segmenting by script gives each
      // part the voice that can pronounce it.
      const fallback = langCode === 'en' ? 'en-IN' : (getRecognitionLang(langCode) || 'en-IN');
      const segments = speechSegments(clean, fallback);
      if (!segments.length) return;

      // Where each segment starts in `clean`, so the caption highlight keeps
      // following the voice across a change of language rather than restarting
      // at zero on every segment.
      let cursor = 0;
      const starts = segments.map((segment) => {
        const at = clean.indexOf(segment.text, cursor);
        const found = at === -1 ? cursor : at;
        cursor = found + segment.text.length;
        return found;
      });

      const speakSegment = (index) => {
        if (epoch !== speechEpochRef.current) return;
        if (index >= segments.length) {
          setIsSpeakingAudio(false);
          setSpeechProgress({ charIndex: -1, spokenText: '' });
          if (isVoiceModeOpenRef.current) setVoiceState('idle');
          return;
        }
        const segment = segments[index];
        nativeSpeech.speak({
          text: segment.text,
          language: segment.lang,
          gender: assistantGender(),
          rate: 0.95,
          pitch: 1.0,
          onStart: () => {
            if (epoch !== speechEpochRef.current) return;
            setIsSpeakingAudio(true);
            setSpeechProgress({ charIndex: starts[index], spokenText: clean });
            if (isVoiceModeOpenRef.current) setVoiceState('speaking');
          },
          onRange: (start) => {
            if (epoch !== speechEpochRef.current) return;
            setSpeechProgress((previous) => (
              previous.spokenText === clean
                ? { charIndex: starts[index] + start, spokenText: clean }
                : previous
            ));
          },
          // Each segment hands on to the next, so a reply that changes script
          // is still one continuous answer rather than only its first clause.
          onEnd: () => speakSegment(index + 1),
          onError: () => speakSegment(index + 1),
        }).catch((err) => {
          console.warn('Native speech error:', err);
          speakSegment(index + 1);
        });
      };
      speakSegment(0);
      return;
    }

    if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
      console.warn('Speech synthesis is not supported in this browser.');
      return;
    }

    try {
      window.speechSynthesis.cancel();
      if (window.speechSynthesis.paused) {
        window.speechSynthesis.resume();
      }
      ttsChunksRef.current = [];
      setIsSpeakingAudio(false);


      // Clean sentence chunks (max ~140 chars each for flawless continuous speech flow)
      const rawSentences = clean.match(/[^.!?।\n,;]+[.!?।\n,;]*/g) || [clean];
      const sentences = [];
      let temp = '';
      for (const s of rawSentences) {
        const trimmed = s.trim();
        if (!trimmed) continue;
        if ((temp + ' ' + trimmed).length < 140) {
          temp = temp ? temp + ' ' + trimmed : trimmed;
        } else {
          if (temp) sentences.push(temp);
          temp = trimmed;
        }
      }
      if (temp) sentences.push(temp);

      if (sentences.length === 0) return;

      ttsChunksRef.current = [...sentences];
      // One voice for the whole reply here, because this path speaks a chunk at
      // a time and a SpeechSynthesisUtterance cannot change language partway.
      // Whichever language covers most of the text is still a better answer
      // than the picker, which was not looking at the text at all.
      const preferred = langCode === 'en' ? 'en-IN' : (getRecognitionLang(langCode) || 'en-IN');
      const targetLang = dominantLanguage(clean, preferred);

      window._activeSpeechUtterances = window._activeSpeechUtterances || [];
      window._activeSpeechUtterances = [];

      // Chrome SpeechSynthesis keep-alive timer (disabled - causes stuttering on Windows)
      // if (window._ttsKeepAliveInterval) clearInterval(window._ttsKeepAliveInterval);
      // window._ttsKeepAliveInterval = setInterval(() => {
      //   if (typeof window !== 'undefined' && 'speechSynthesis' in window && window.speechSynthesis.speaking) {
      //     window.speechSynthesis.pause();
      //     window.speechSynthesis.resume();
      //   }
      // }, 3500);

      // The caption follows the voice, and the voice arrives one chunk at a
      // time. `onboundary` reports an offset into the *chunk*, so the offsets
      // of the chunks already spoken have to be added back to get a position in
      // the whole utterance. Rebuilt with the same single space used to join
      // chunks above, so the two strings agree character for character.
      const spokenWhole = sentences.join(' ');
      let spokenBase = 0;
      setSpeechProgress({ charIndex: 0, spokenText: spokenWhole });

      const speakNextSentence = () => {
        if (ttsChunksRef.current.length === 0) {
          setIsSpeakingAudio(false);
          setSpeechProgress({ charIndex: -1, spokenText: '' });
          if (window._ttsKeepAliveInterval) clearInterval(window._ttsKeepAliveInterval);
          return;
        }

        const sentence = ttsChunksRef.current.shift();
        const utterance = new SpeechSynthesisUtterance(sentence);
        window._activeSpeechUtterances.push(utterance); // Prevent GC

        const chunkStart = spokenBase;
        spokenBase += sentence.length + 1;   // + the joining space
        utterance.onboundary = (event) => {
          if (event.name && event.name !== 'word') return;
          setSpeechProgress((previous) => (
            previous.spokenText === spokenWhole
              ? { charIndex: chunkStart + (event.charIndex || 0), spokenText: spokenWhole }
              : previous
          ));
        };

        utterance.lang = targetLang;
        utterance.rate = 0.95; // Natural human pace
        utterance.pitch = 1.0;

        const voices = window.speechSynthesis.getVoices();
        if (voices && voices.length > 0) {
          const langPrefix = targetLang.split('-')[0].toLowerCase();
          const speaksLanguage = (v) =>
            v.lang.toLowerCase() === targetLang.toLowerCase() ||
            v.lang.toLowerCase().startsWith(langPrefix);
          const candidates = voices.filter(speaksLanguage);

          // Match the character's gender. Without this the first voice the
          // system happened to return was used, so a female character was
          // frequently given a man's voice.
          const wanted = assistantGender();
          const sameGender = candidates.filter((v) => voiceGender(v.name) === wanted);
          const pool = sameGender.length ? sameGender : candidates;

          // Within the right gender, prefer the higher-quality neural voices.
          const exactLocale = pool.filter((v) => v.lang.toLowerCase() === targetLang.toLowerCase());
          const preferred = exactLocale.length ? exactLocale : pool;
          const natural = preferred.find((v) => /natural|neural|online|google/i.test(v.name));
          // The voice picked in Settings -> Voice, when it speaks this reply's
          // language; otherwise the automatic choice above.
          const picked = chosenVoice(voices);
          const pickedFits = picked && picked.lang.toLowerCase().slice(0, 2) === targetLang.toLowerCase().slice(0, 2);
          const matching = (pickedFits ? picked : null) || natural || preferred[0];
          if (matching) utterance.voice = matching;
        }

        utterance.onstart = () => {
          setIsSpeakingAudio(true);
          if (isVoiceModeOpenRef.current) setVoiceState('speaking');
        };

        utterance.onend = () => {
          const idx = window._activeSpeechUtterances.indexOf(utterance);
          if (idx >= 0) window._activeSpeechUtterances.splice(idx, 1);

          if (ttsChunksRef.current.length > 0) {
            speakNextSentence();
          } else {
            setIsSpeakingAudio(false);
            if (window._ttsKeepAliveInterval) clearInterval(window._ttsKeepAliveInterval);
          }
        };

        utterance.onerror = (ev) => {
          console.warn('TTS utterance note:', ev?.error || ev);
          const idx = window._activeSpeechUtterances.indexOf(utterance);
          if (idx >= 0) window._activeSpeechUtterances.splice(idx, 1);

          if (ttsChunksRef.current.length > 0) {
            speakNextSentence();
          } else {
            setIsSpeakingAudio(false);
            if (window._ttsKeepAliveInterval) clearInterval(window._ttsKeepAliveInterval);
          }
        };

        /* Speaking starts here, not at utterance.onstart.
         *
         * onstart is the documented signal and it is not a dependable one:
         * WebView2 delays it, and for a short chunk it can be skipped
         * altogether. The character's mouth is driven by this flag, so a
         * missed onstart is a character that stands still while the voice
         * plays - which is exactly what was reported. The reply is spoken in
         * chunks of about 140 characters, so there were many chances to miss.
         *
         * Calling speak() is the honest moment: the request has been made.
         * onstart still fires when it fires, and setting the same flag twice
         * costs nothing. */
        setIsSpeakingAudio(true);
        if (isVoiceModeOpenRef.current) setVoiceState('speaking');

        window.speechSynthesis.speak(utterance);
      };

      const voices = window.speechSynthesis.getVoices();
      if (voices.length > 0 || voicesLoadedRef.current) {
        speakNextSentence();
      } else {
        const onVoicesChanged = () => {
          voicesLoadedRef.current = true;
          window.speechSynthesis.removeEventListener('voiceschanged', onVoicesChanged);
          speakNextSentence();
        };
        window.speechSynthesis.addEventListener('voiceschanged', onVoicesChanged);
        setTimeout(() => {
          window.speechSynthesis.removeEventListener('voiceschanged', onVoicesChanged);
          if (!voicesLoadedRef.current) {
            voicesLoadedRef.current = true;
            speakNextSentence();
          }
        }, 400);
      }
    } catch (e) {
      console.warn('Speech synthesis error:', e);
      setIsSpeakingAudio(false);
    }
  };

  /* Ask the assistant to speak, on its own, and write down what happened.

     A fault that makes no sound and shows no message cannot be investigated
     from outside the window: there is nothing to click from here and no
     console to read. So when the backend says a speech self-test is wanted,
     the page runs one itself on load and records the result. Off unless
     SMARAN_SELFTEST asks for it. */
  useEffect(() => {
    let cancelled = false;
    fetch(`${API_BASE}/api/selftest`, { credentials: 'include' })
      .then((r) => (r.ok ? r.json() : null))
      .then(async (flags) => {
        if (cancelled) return;
        if (flags?.mic) {
          // Ask the same question the voice screen asks, and write down the
          // answer. "Voice input unavailable" has four possible causes and the
          // label does not say which, so the label cannot be diagnosed from it.
          const md = navigator.mediaDevices;
          noteForLog(`mic check: secureContext=${window.isSecureContext} `
            + `origin=${location.origin} mediaDevices=${!!md} `
            + `getUserMedia=${!!(md && md.getUserMedia)}`);
          if (md?.getUserMedia) {
            md.getUserMedia({ audio: true })
              .then((s) => {
                const tracks = s.getAudioTracks();
                noteForLog(`mic granted: tracks=${tracks.length} `
                  + `label=${tracks[0]?.label || '(none)'} `
                  + `state=${tracks[0]?.readyState} muted=${tracks[0]?.muted}`);
                tracks.forEach((x) => x.stop());
              })
              .catch((e) => noteForLog(`mic refused: ${e?.name}: ${e?.message}`));
          }
          try {
            const devices = await navigator.mediaDevices.enumerateDevices();
            const inputs = devices.filter((d) => d.kind === 'audioinput');
            noteForLog(`audio inputs seen: ${inputs.length} `
              + inputs.map((d) => d.label || '(unlabelled)').join(' | ').slice(0, 200));
          } catch (e) {
            noteForLog(`enumerateDevices failed: ${e?.name}: ${e?.message}`);
          }
        }
        if (!flags?.speech) return;
        noteForLog(`selftest starting: audioEnabled=${audioEnabled} `
          + `autoSpeak=${autoSpeakEnabled} lang=${selectedLanguage} `
          + `voices=${(window.speechSynthesis?.getVoices?.() || []).length} `
          + `AudioContext=${typeof window.AudioContext !== 'undefined'}`);
        window.setTimeout(() => speakText('This is a speech self test.', 'en'), 2500);
      })
      .catch(() => { /* no self-test wanted */ });
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const fetchSpeechPiece = async (text, langCode = selectedLanguage) => {
    return fetchLocalSpeech({
      text,
      language: langCode,
      speed: 0.95,
      // The character on screen decides the voice. Without this every
      // character read aloud in the same woman's voice, which is what a
      // male character speaking as a woman was.
      gender: assistantGender(),
      // Settings -> Voice -> Read-aloud voice. "gemini" reads every
      // model's reply in Google's voice; the backend falls back to the
      // usual voices if it cannot.
      engine: localStorage.getItem('sm_read_voice') === 'gemini' ? 'gemini' : undefined,
      headers: { Authorization: `Bearer ${token}` },
    });
  };
  // One piece played to its end; rejects if the audio element refuses it.
  const playSpeechBlob = (blob) => new Promise((resolve, reject) => {
    const url = URL.createObjectURL(blob);
    generatedAudioUrlRef.current = url;
    const audio = new Audio(url);
    audio.volume = 1.0;
    audio.muted = false;
    generatedAudioRef.current = audio;
    trackVoice(audio, blob);
    const release = () => {
      URL.revokeObjectURL(url);
      if (generatedAudioUrlRef.current === url) generatedAudioUrlRef.current = '';
      if (generatedAudioRef.current === audio) generatedAudioRef.current = null;
    };
    audio.onplay = () => {
      setIsSpeakingAudio(true);
      if (isVoiceModeOpenRef.current) setVoiceState('speaking');
    };
    audio.onended = () => { release(); resolve(); };
    audio.onerror = () => { release(); reject(new Error('the audio element rejected the file')); };
    audio.play().then(() => {
      noteForLog(`play() resolved: ${blob.size} bytes, duration=${audio.duration}, `
        + `muted=${audio.muted}, volume=${audio.volume}, paused=${audio.paused}`);
    }, (playErr) => {
      // Superseded or paused on purpose: the next piece is not wanted either.
      if (playErr?.name === 'AbortError') { release(); resolve(); return; }
      release();
      reject(new Error(`audio.play() error: ${playErr?.message || playErr}`));
    });
  });


  /* The phone's own voice, sentence by sentence while the reply is written.
   *
   * With no computer behind it the phone waited for the whole answer from the
   * on-phone or cloud model and only then started to speak: on a long reply,
   * many silent seconds (owner, 2026-12-09: "kafi late response deta hai").
   * Each finished sentence now goes to Android's voice as soon as it exists
   * and the next one is queued behind it. isSpeakingAudio stays true from
   * the first sentence to the last, so the call does not start listening in
   * a gap between two sentences of the same answer. */
  const createNativeSpeechStream = (langCode = selectedLanguage) => {
    if (!isNativeApp()) return null;
    stopSpeaking();
    const epoch = speechEpochRef.current;
    const fallback = langCode === 'en' ? 'en-IN' : (getRecognitionLang(langCode) || 'en-IN');
    const queue = [];
    let ended = false;
    let busy = false;
    let started = false;
    const done = () => {
      if (epoch !== speechEpochRef.current) return;
      setIsSpeakingAudio(false);
      setSpeechProgress({ charIndex: -1, spokenText: '' });
      if (isVoiceModeOpenRef.current) setVoiceState('idle');
    };
    const next = () => {
      if (epoch !== speechEpochRef.current) return;
      const segment = queue.shift();
      if (!segment) {
        busy = false;
        if (ended) done();
        return;
      }
      busy = true;
      nativeSpeech.speak({
        text: segment.text,
        language: segment.lang,
        gender: assistantGender(),
        rate: 0.95,
        pitch: 1.0,
        onStart: () => {
          if (epoch !== speechEpochRef.current) return;
          setIsSpeakingAudio(true);
          if (isVoiceModeOpenRef.current) setVoiceState('speaking');
        },
        onEnd: next,
        onError: next,
      }).catch(next);
    };
    return {
      push(raw) {
        if (epoch !== speechEpochRef.current) return;
        const clean = speakableText(raw);
        if (!clean) return;
        for (const segment of speechSegments(clean, fallback)) queue.push(segment);
        if (!started) {
          started = true;
          setIsSpeakingAudio(true);
          if (isVoiceModeOpenRef.current) setVoiceState('speaking');
        }
        if (!busy) next();
      },
      end() {
        ended = true;
        if (!busy && !queue.length) {
          if (started) done();
        }
      },
    };
  };

  /* Speaking while the reply is still being written (voice turns).
   *
   * The voice used to wait for the whole answer: every token streamed, then
   * the first sentence was synthesised, then it played - several silent
   * seconds on a long reply, which is the "it replies late" report. Now each
   * finished sentence is handed over as it arrives and plays while the next
   * is written. push() takes raw reply text; end() says nothing more comes. */
  const createSpeechStream = (langCode = selectedLanguage) => {
    if (!audioEnabled) return null;
    if (noBackend()) return createNativeSpeechStream(langCode);
    stopSpeaking();
    const epoch = speechEpochRef.current;
    const pieces = [];
    const pending = [];
    let ended = false;
    let running = false;
    let wake = null;
    const ahead = localStorage.getItem('sm_read_voice') === 'gemini' ? 2 : 1;
    const ask = (i) => {
      if (i >= pieces.length || pending[i]) return;
      pending[i] = fetchSpeechPiece(pieces[i], langCode);
      pending[i].catch(() => {});
    };
    const nudge = () => { const resume = wake; wake = null; resume?.(); };
    const run = async () => {
      running = true;
      try {
        for (let i = 0; ; i += 1) {
          while (i >= pieces.length) {
            if (ended) { if (epoch === speechEpochRef.current) setIsSpeakingAudio(false); return; }
            await new Promise((resolve) => { wake = resolve; });
            if (epoch !== speechEpochRef.current) return;
          }
          ask(i);
          for (let k = 1; k <= ahead; k += 1) ask(i + k);
          const blob = await pending[i];
          if (epoch !== speechEpochRef.current) return;
          await playSpeechBlob(blob);
          if (epoch !== speechEpochRef.current) return;
        }
      } catch (error) {
        if (epoch !== speechEpochRef.current) return;
        reportSpeechFailure(`${error?.name || 'Error'}: ${error?.message || error}`, pieces.join(' '), langCode);
      }
    };
    return {
      push(raw) {
        if (epoch !== speechEpochRef.current) return;
        const clean = speakableText(raw);
        if (!clean) return;
        for (const piece of speechChunks(clean)) pieces.push(piece);
        ask(pieces.length - 1);
        if (!running) run();
        nudge();
      },
      end() { ended = true; nudge(); },
    };
  };

  const speakText = async (text, langCode = selectedLanguage) => {
    if (!audioEnabled || !text?.trim()) {
      noteForLog(`speak skipped: audioEnabled=${audioEnabled} textLength=${(text || '').trim().length}`);
      return;
    }
    const clean = speakableText(text);
    if (!clean) return;

    stopSpeaking();

    /* On native mobile app or when no backend is paired, use native speech synthesis.
       Android WebView lacks browser TTS, so nativeSpeech bridges directly to Android TextToSpeech. */
    if (noBackend()) {
      speakNativeText(clean, langCode);
      return;
    }

    // The backend speaks first: it serves free natural neural voices for every
    // supported language. Windows itself usually ships English-only voices, so
    // going native first would read Hindi/Gujarati/Tamil in an English accent.
    // The browser voice remains the fallback when the backend cannot synthesize.
    const epoch = speechEpochRef.current;
    try {
      /* In pieces, the first one small. The whole reply was synthesised
         before a sound was made: a long answer read aloud on the phone took
         about 20 s to start (Kokoro on the computer). Now the first sentence
         is asked for alone and plays while the next piece is being made. */
      const pieces = speechChunks(clean);
      const fetchPiece = (text) => fetchSpeechPiece(text, langCode);
      const playPiece = playSpeechBlob;

      /* Pieces are asked for ahead of playback. One ahead is enough for the
         standard voices (about a second each); the Gemini voice takes about
         five, so after a short first sentence the reply stopped mid-way
         waiting for the next piece - it keeps two ahead. */
      const ahead = localStorage.getItem('sm_read_voice') === 'gemini' ? 2 : 1;
      const pending = [];
      const ask = (i) => {
        if (i >= pieces.length || pending[i]) return;
        pending[i] = fetchPiece(pieces[i]);
        pending[i].catch(() => {});   // its failure is reported when it is reached
      };
      ask(0);
      for (let i = 0; i < pieces.length; i += 1) {
        for (let k = 1; k <= ahead; k += 1) ask(i + k);
        const blob = await pending[i];
        if (epoch !== speechEpochRef.current) return;
        await playPiece(blob);
        if (epoch !== speechEpochRef.current) return;
      }
      setIsSpeakingAudio(false);
    } catch (error) {
      if (epoch !== speechEpochRef.current) return;
      reportSpeechFailure(`${error?.name || 'Error'}: ${error?.message || error}`,
                          clean, langCode);
    }
  };

  /* Speaking used to fail in silence.
     Every failure fell through to speakNativeText, the browser's own
     speech synthesis - which in the desktop window has no voices installed,
     so it produced nothing and said nothing about producing nothing. From
     the outside that is indistinguishable from a broken feature, and it is
     why "Speak does not work" could not be diagnosed: there was no evidence
     anywhere, in any log, that anything had gone wrong.
     The fallback is still tried, because in a real browser it does work. But
     it is now checked for having a voice at all, and either way the reason is
     put where a person can read it. */
  const noteForLog = (message) => {
    try {
      fetch(`${API_BASE}/api/client-log`, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ context: 'speech', message: String(message).slice(0, 500) }),
      }).catch(() => {});
    } catch { /* logging must never be the thing that breaks */ }
  };

  const reportSpeechFailure = (reason, text, langCode) => {
    noteForLog(`playback failed: ${reason}`);
    setIsSpeakingAudio(false);
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      speakNativeText(text, langCode);
      return;
    }
    // Recorded, not shown. Nothing about a playback fault belongs in the
    // sidebar; it goes to the log where it can be read without cluttering
    // the screen someone is trying to use.
    console.warn(`Could not play the voice: ${reason}`);
  };

  const stopSpeaking = useCallback(() => {
    speechEpochRef.current += 1;
    if (isNativeApp()) {
      nativeSpeech.stopSpeaking().catch(() => {});
    }
    // Nothing is being said any more, so the caption must stop looking as
    // though it is being read out. Ending a call already stops the voice; a
    // caption frozen mid-highlight would be the visible half of that old bug.
    setSpeechProgress({ charIndex: -1, spokenText: '' });
    ttsChunksRef.current = [];
    if (generatedAudioRef.current) {
      try {
        generatedAudioRef.current.pause();
        generatedAudioRef.current.currentTime = 0;
      } catch  {}
      generatedAudioRef.current = null;
    }
    if (generatedAudioUrlRef.current) {
      URL.revokeObjectURL(generatedAudioUrlRef.current);
      generatedAudioUrlRef.current = '';
    }
    if (window._ttsKeepAliveInterval) clearInterval(window._ttsKeepAliveInterval);
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
    setIsSpeakingAudio(false);
  }, []);

  /**
   * Send what has been recorded so far and get the text back.
   *
   * `keep` leaves the audio in place instead of consuming it, which is what
   * makes a live reading possible: the same growing recording is sent again a
   * second later, so the transcript is of the whole utterance every time and
   * no words are lost at a chunk boundary. MediaRecorder only puts container
   * headers in its first chunk, so the pieces cannot be decoded on their own
   * anyway - re-sending the whole thing is not a shortcut, it is the only
   * correct way to do this with what the browser gives us.
   *
   * `live` asks the backend to decode for speed rather than for accuracy,
   * because this reading is about to be replaced by the next one.
   */
  const transcribeRecordedAudio = async ({ keep = false, live = false } = {}) => {
    if (!audioChunksRef.current || audioChunksRef.current.length === 0) return '';
    /* There is no backend to send this to. Posting anyway reached the app's
       own file server, which answers every path with index.html and a 200, so
       res.ok was true and JSON.parse choked on a doctype - reported as
       "Speech recognition could not run: Unexpected token '<'". */
    if (noBackend()) {
      audioChunksRef.current = [];
      lastTranscribeErrorRef.current = 'this phone has no computer linked to '
        + 'transcribe the recording, and its own recogniser did not start.';
      return '';
    }
    try {
      const mimeType = MediaRecorder.isTypeSupported('audio/webm;codecs=opus')
        ? 'audio/webm;codecs=opus'
        : MediaRecorder.isTypeSupported('audio/webm')
          ? 'audio/webm'
          : 'audio/mp4';
      const audioBlob = new Blob(audioChunksRef.current, { type: mimeType });
      if (!keep) audioChunksRef.current = [];
      if (audioBlob.size < 500) return '';
      const formData = new FormData();
      formData.append('file', audioBlob, 'voice_query.webm');
      // Reply language does not identify the language spoken into the mic.
      formData.append('language', 'auto');
      formData.append('request_id', window.crypto?.randomUUID?.() || `${Date.now()}`);
      if (live) formData.append('live', '1');
      const res = await fetch(`${API_BASE}/api/voice/transcribe`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
        body: formData,
      });
      if (res.ok) {
        const data = await res.json();
        // The backend now says why it produced nothing. Carrying that up
        // matters because the caller's only message was about microphone
        // permission, which is the wrong thing to tell someone whose
        // microphone is working and whose speech engine is not.
        lastTranscribeErrorRef.current = data?.error || '';
        return (data?.transcript || '').trim();
      }
      lastTranscribeErrorRef.current = `The server answered ${res.status}.`;
    } catch (e) {
      lastTranscribeErrorRef.current = e?.message || 'The request did not complete.';
      console.warn('Backend voice transcribe error:', e);
    }
    return '';
  };

  /* Both Speak and dictation need a backend: one to turn recorded audio into
     words, the other to turn an answer into sound. On a phone with no
     computer linked there is neither, and what happened instead was a
     microphone that started, a button that lit up, and silence - which reads
     as the feature being broken rather than absent. */
  /** The reply in flight from a provider or backend stream, so Stop can end it. */
  const directAbortRef = useRef(null);
  const chatAbortRef = useRef(null);
  const handleStopGeneration = useCallback(() => {
    try { directAbortRef.current?.abort(); } catch {}
    try { chatAbortRef.current?.abort(); } catch {}
    chatAbortRef.current = null;
    directAbortRef.current = null;
    incomingQueueRef.current = [];
    if (typewriterTimerRef.current) {
      clearInterval(typewriterTimerRef.current);
      typewriterTimerRef.current = null;
    }
    setStreaming(false);
    streamingRef.current = false;
  }, []);
  // A spoken message recorded for an on-phone model (16 kHz WAV, base64), sent as audio.
  const voiceClipRef = useRef(null);
  // Recording a voice message for the phone's own model (Edge Gallery style).
  const recorderRef = useRef(null);
  const [recordingSince, setRecordingSince] = useState(0);

  /* messages, readable without waiting for a re-render. The streaming path
     needs the list as it stands right now to save it. */
  const messagesRef = useRef([]);
  const loadedHistorySession = useRef(null);
  useEffect(() => { messagesRef.current = messages; }, [messages]);

  const voiceNeedsHost = () => isNativeApp() && !loadLink()?.url;

  const sayVoiceUnavailable = () => {
    window.dispatchEvent(new CustomEvent('smaran:dictation-error', {
      detail: {
        // Two different answers, and they used to be given as one.
        // Reading a reply aloud needs a model, nothing more - the phone has a
        // voice of its own. Hearing you needs a computer, because a WebView
        // has no speech recognition at all.
        message: 'Set up a model first — Settings → AI Provider — and the '
          + 'assistant will speak its answers on this phone. Hearing you is '
          + 'the part that needs a linked computer.',
      },
    }));
  };

  const openVoiceMode = () => {
    // Reading a reply aloud needs no backend - the WebView has a voice. What
    // it cannot do without one is hear you, so a session that can only speak
    // says as much rather than sitting there waiting for words.
    // A standalone phone can still hear and speak through Android's native
    // services.  The host/model check belongs to sending an answer, not to
    // opening the microphone UI.  Keeping it here made Voice Assistant show
    // “voice input unavailable” before native speech was even attempted.
    if (voiceNeedsHost() && !standalone.isReady() && !isNativeApp()) {
      sayVoiceUnavailable();
      return;
    }

    // Ensure any leftover dictation recognition is cleanly stopped
    if (recognitionRef.current) {
      try { recognitionRef.current.stop(); } catch  {}
    }
    stopSpeaking();
    setIsVoiceModeOpen(true);
    voiceSessionRef.current += 1;
    isVoiceModeOpenRef.current = true;
    setVoiceTranscript('');
    setVoiceAiResponse('');
    setVoiceState('listening');
    // Keep hearing commands after this app stops being the one on screen.
    // Opening something puts it in the background, and everything in this file
    // stops running there; the service does not. Started with the call so the
    // notification only exists while a call does.
    startBackgroundListening();
  };

  const closeVoiceMode = () => {
    setCameraCall(false);
    // A call that "Hey SMARAN" brought up over another app ends by going
    // back to that app, the way an assistant gets out of the way. Otherwise
    // the only way back was swiping SMARAN out of the recent apps - and on
    // this phone that kills it, wake word included.
    if (wakeBroughtUpRef.current) {
      wakeBroughtUpRef.current = false;
      moveAppToBack();
    }
    setIsVoiceModeOpen(false);
    voiceSessionRef.current += 1;
    isVoiceModeOpenRef.current = false;
    pendingVoiceCommandRef.current = null;
    // Ending the call ends the listening, and takes the notification with it.
    // A microphone left held after the call is over is the thing nobody
    // forgives, and the notification would be the only sign of it.
    // Unless "Hey SMARAN" is switched on: then listening for it is what the
    // user asked for, and it carries on.
    if (!heySmaranOn()) stopBackgroundListening();
    stopSpeaking();
    setVoiceState('idle');
    // Ending a call should end what was on screen with it. These were left
    // set, so the last thing said stayed up after the call finished and was
    // still there on the way back in.
    setVoiceTranscript('');
    setVoiceAiResponse('');
  };

  // The Start/End Voice Call keyboard shortcut (App -> utils/shortcuts).
  const voiceToggleRef = useRef(null);
  voiceToggleRef.current = () => (isVoiceModeOpenRef.current ? closeVoiceMode() : openVoiceMode());
  const visionOpenRef = useRef(null);
  visionOpenRef.current = () => {
    setCameraCall(true);
    if (!isVoiceModeOpenRef.current) openVoiceMode();
  };
  useEffect(() => {
    if (!liveVisionRequested) return;
    visionOpenRef.current();
    onLiveVisionOpened?.();
  }, [liveVisionRequested, onLiveVisionOpened]);
  useEffect(() => {
    const toggle = () => voiceToggleRef.current?.();
    window.addEventListener('smaran:toggle-voice', toggle);
    return () => window.removeEventListener('smaran:toggle-voice', toggle);
  }, []);

  // The Android shell asks the page before finishing the Activity. Register
  // the voice surface as a topmost layer so Back closes it predictably.
  // One history entry survives tools -> Speak transitions. Separate hooks let
  // the closing tools sheet pop the newly opened voice screen immediately.
  useBackClose([
    { open: isVoiceModeOpen, close: closeVoiceMode },
    { open: mobileToolsOpen, close: () => setMobileToolsOpen(false) },
    { open: modelSheetOpen, close: () => setModelSheetOpen(false) },
  ]);

  // Sidebar Voice is continuous dictation into the composer. Speak remains a
  // separate two-way voice conversation with spoken assistant responses.
  useEffect(() => {
    const stop = () => {
      const active = sidebarDictationRef.current;
      if (active?.kind === 'recording') {
        // Before the recorder, so no further live reading is started for a
        // recording that is ending.
        if (active.live) window.clearInterval(active.live);
        try { active.recorder.stop(); } catch  {}
        active.stream?.getTracks?.().forEach((track) => track.stop());
      } else {
        try { active?.stop?.(); } catch  {}
      }
      sidebarDictationRef.current = null;
      setIsDictating(false);
      window.dispatchEvent(new CustomEvent('smaran:dictation-state', { detail: { active: false } }));
      // What was dictated, as meant: no um/uh, self-corrections applied,
      // noise ("Thank you for watching") dropped. After the recogniser's last
      // words have landed; what was typed before dictation is left alone.
      if (active && typeof active.startingText === 'string') {
        const before = active.startingText;
        window.setTimeout(() => {
          const now = inputValueRef.current || '';
          if (!now.startsWith(before)) return;
          const cleaned = correctNames(cleanDictation(now.slice(before.length)), dictationWords());
          setInput([before, cleaned].filter(Boolean).join(' ').trim());
        }, 600);
      }
    };
    const startRecordedDictation = async () => {
      if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder) {
        window.dispatchEvent(new CustomEvent('smaran:dictation-error', {
          detail: {
            message: micIsBlockedByOrigin()
              ? MIC_BLOCKED_REASON
              : 'This browser cannot access a microphone for dictation.',
          },
        }));
        return;
      }
      try {
        const stream = await openMicrophone();
        const mimeType = MediaRecorder.isTypeSupported('audio/webm;codecs=opus') ? 'audio/webm;codecs=opus' : 'audio/webm';
        const recorder = new MediaRecorder(stream, { mimeType });
        const startingText = inputValueRef.current.trim();
        audioChunksRef.current = [];
        recorder.ondataavailable = (event) => { if (event.data?.size) audioChunksRef.current.push(event.data); };
        recorder.onstop = async () => {
          const transcript = cleanDictation(await transcribeRecordedAudio());
          if (transcript) {
            setInput([startingText, transcript].filter(Boolean).join(' ').trim());
            return;
          }
          // Two different situations were reported with one sentence about
          // microphone permission: the engine heard nothing, and the engine
          // did not run. The second is not the microphone's fault and the
          // advice was sending people to check a setting that was fine.
          const failure = lastTranscribeErrorRef.current;
          window.dispatchEvent(new CustomEvent('smaran:dictation-error', {
            detail: {
              message: failure
                ? `Speech recognition could not run: ${failure}`
                : 'No speech was heard. The microphone is working; try speaking closer to it.',
            },
          }));
        };
        /* Read it back while it is still being spoken.
         *
         * Before this, nothing was transcribed until the recorder stopped:
         * you spoke, pressed stop, waited for the whole recording to upload
         * and decode, and only then saw text. That wait is the whole of what
         * made dictation here feel slow next to tools that type as you talk.
         *
         * Every tick sends the recording so far. One request is in flight at
         * a time - a slow machine must fall behind by showing fewer readings,
         * never by queueing up a backlog of them - and the newest answer wins.
         * When the recorder stops, one last full-quality pass replaces the
         * provisional text. */
        let inFlight = false;
        const live = window.setInterval(async () => {
          if (inFlight || !sidebarDictationRef.current) return;
          inFlight = true;
          try {
            const partial = await transcribeRecordedAudio({ keep: true, live: true });
            // Discarded if dictation ended while this was in the air, so a
            // late answer cannot overwrite the finished text.
            if (partial && sidebarDictationRef.current) {
              setInput([startingText, partial].filter(Boolean).join(' ').trim());
            }
          } finally {
            inFlight = false;
          }
        }, LIVE_DICTATION_MS);

        sidebarDictationRef.current = { kind: 'recording', recorder, stream, live };
        recorder.start(250);
        setIsDictating(true);
        composerRef.current?.focus?.();
        window.dispatchEvent(new CustomEvent('smaran:dictation-state', { detail: { active: true } }));
      } catch (error) {
        const message = error?.name === 'NotAllowedError'
          ? 'Microphone permission was denied. Allow it in the app or browser settings, then try again.'
          : 'Microphone could not be started.';
        window.dispatchEvent(new CustomEvent('smaran:dictation-error', { detail: { message } }));
      }
    };
    /* The phone's own recogniser, which is the right one to ask on a phone.
       Before this, dictation on Android tried the WebView's Web Speech API,
       watched it fail, and fell back to posting the recording to a backend
       that is not there - so the app answered its own request with index.html
       and the screen said "Unexpected token '<'". */
    const startNativeDictation = async () => {
      const startingText = inputValueRef.current.trim();
      let heardSpeech = false;
      const session = { kind: 'native', stop: () => {}, startingText };
      sidebarDictationRef.current = session;
      setIsDictating(true);
      try {
        const stopListening = await nativeSpeech.listen({
          language: getRecognitionLang(selectedLanguage),
          continuous: true,
          onText: (heard) => {
            if (heard) heardSpeech = true;
            setInput([startingText, heard].filter(Boolean).join(' ').trim());
          },
          onEnd: ({ reason, message } = {}) => {
            if (sidebarDictationRef.current === session) stop();
            if (message || (!heardSpeech && reason === 'no-speech')) {
              window.dispatchEvent(new CustomEvent('smaran:dictation-error', {
                detail: { message: message || 'No speech was recognized. Tap Dictate and try speaking again.' },
              }));
            }
          },
        });
        if (stopListening.ended || sidebarDictationRef.current !== session) {
          await stopListening.cancel();
          return;
        }
        session.stop = stopListening;
        session.cancel = stopListening.cancel;
        setIsDictating(true);
        window.dispatchEvent(new CustomEvent('smaran:dictation-state', { detail: { active: true } }));
      } catch (error) {
        if (sidebarDictationRef.current === session) stop();
        window.dispatchEvent(new CustomEvent('smaran:dictation-error', {
          detail: { message: error?.message || 'The phone could not start listening.' },
        }));
      }
    };

    const toggle = async () => {
      if (sidebarDictationRef.current) { stop(); return; }

      /* No microphone exists on this origin, so nothing below can work.
         Said first, and said exactly, because the failure it used to produce -
         "voice input unavailable", with a Try again button - is for something
         that might work next time, and this will not. */
      if (micIsBlockedByOrigin()) {
        window.dispatchEvent(new CustomEvent('smaran:dictation-error', {
          detail: { message: MIC_BLOCKED_REASON },
        }));
        return;
      }

      if (isNativeApp() && await nativeSpeech.available()) {
        await startNativeDictation();
        return;
      }

      // No recogniser on the device, and no computer to send the recording to.
      // Recording anyway would produce a lit button and never a word.
      if (isNativeApp() && !loadLink()?.url
          && !(window.SpeechRecognition || window.webkitSpeechRecognition)) {
        window.dispatchEvent(new CustomEvent('smaran:dictation-error', {
          detail: {
            message: 'This phone has no speech recogniser available. On most '
              + 'Android phones that is Google’s app being disabled or a '
              + 'missing language pack; a linked computer can transcribe instead.',
          },
        }));
        return;
      }
      const Recognition = window.SpeechRecognition || window.webkitSpeechRecognition;
      // Once the browser's speech service has failed, it fails every time.
      // Trying it first on each click meant the button lit up, the service
      // died, and the button went out again before the recorder that actually
      // works had a chance - which is the flash of red people were seeing.
      if (!Recognition || speechServiceDeadRef.current) {
        await startRecordedDictation();
        return;
      }
      const recognition = new Recognition();
      recognition.lang = getRecognitionLang(selectedLanguage);
      // Settings -> Voice: keep listening through pauses, or stop at the first one.
      recognition.continuous = continuousDictation();
      recognition.interimResults = true;
      const startingText = inputValueRef.current.trim();
      recognition.onresult = (event) => {
        let finalText = ''; let interimText = '';
        for (let i = 0; i < event.results.length; i += 1) {
          const text = event.results[i][0]?.transcript || '';
          if (event.results[i].isFinal) finalText += text; else interimText += text;
        }
        setInput([startingText, finalText, interimText].filter(Boolean).join(' ').trim());
      };
      // Web Speech is a cloud service wearing a browser API. In an Android
      // WebView and in the desktop WebView2, window.webkitSpeechRecognition
      // usually exists, so the check above hands it the job - and then it
      // fails here with 'network' or 'service-not-allowed' because no speech
      // service is bound. Dictation simply stopped with an error and never
      // reached the local recorder, which is why Speak did nothing on the
      // phone. These errors mean the service is unusable, not that the
      // microphone is; fall through to recording and this app's own
      // transcription, which runs locally and needs nobody's cloud.
      const SERVICE_UNAVAILABLE = ['network', 'service-not-allowed', 'language-not-supported'];
      recognition.onerror = (event) => {
        if (SERVICE_UNAVAILABLE.includes(event.error)) {
          // Remembered, so the next click goes straight to the recorder.
          speechServiceDeadRef.current = true;
          stop();
          startRecordedDictation();
          return;
        }
        const message = event.error === 'not-allowed'
          ? 'Microphone permission was denied. Allow it in the app or browser settings, then try again.'
          : event.error === 'aborted' ? '' : `Voice dictation stopped: ${event.error || 'unknown error'}.`;
        if (message) window.dispatchEvent(new CustomEvent('smaran:dictation-error', { detail: { message } }));
        stop();
      };
      recognition.onend = () => { if (sidebarDictationRef.current === recognition) stop(); };
      recognition.startingText = startingText;
      sidebarDictationRef.current = recognition;
      try {
        recognition.start();
        setIsDictating(true);
        composerRef.current?.focus?.();
        window.dispatchEvent(new CustomEvent('smaran:dictation-state', { detail: { active: true } }));
      } catch  { stop(); }
    };
    window.addEventListener('smaran:toggle-dictation', toggle);
    return () => {
      window.removeEventListener('smaran:toggle-dictation', toggle);
      sidebarDictationRef.current?.cancel?.();
      stop();
    };
  }, [selectedLanguage]);

  // The pet sits above the composer, and the composer changes height - it
  // stacks into two rows on a phone and grows as the text box fills. A fixed
  // offset is what put the pet on top of the input bar. Publish the real
  // height so anything anchored above it can follow.
  const composerShellRef = useRef(null);
  useEffect(() => {
    const shell = composerShellRef.current;
    if (!shell || typeof ResizeObserver === 'undefined') return undefined;
    let lastHeight = -1;
    const publish = (entries) => {
      const nextHeight = Math.round(entries?.[0]?.contentRect?.height ?? shell.offsetHeight);
      if (nextHeight === lastHeight) return;
      lastHeight = nextHeight;
      document.documentElement.style.setProperty('--sm-composer-h', `${nextHeight}px`);
    };
    publish();
    const observer = new ResizeObserver(publish);
    observer.observe(shell);
    return () => observer.disconnect();
  }, []);

  /* Keeping the box you are typing in on screen.

     A phone's on-screen keyboard takes half the window. The layout is sized
     in dvh, so the page shrinks under it and the composer - which is at the
     bottom - ends up below the fold. Tapping the box, or the dictate button
     beside it, appeared to make the input bar vanish.

     visualViewport reports the space the keyboard actually left, which is the
     only reliable measure of it; there is no keyboard event on the web. */
  const composerShell = composerShellRef;
  useEffect(() => {
    const viewport = window.visualViewport;
    if (!viewport) return undefined;

    const keepInView = () => {
      const hiddenByKeyboard = window.innerHeight - viewport.height > 120;
      if (!hiddenByKeyboard) return;
      // A frame later, so it runs after the browser has finished resizing.
      window.requestAnimationFrame(() => {
        composerShell.current?.scrollIntoView({ block: 'end', behavior: 'smooth' });
      });
    };

    viewport.addEventListener('resize', keepInView);
    return () => viewport.removeEventListener('resize', keepInView);
  }, []);

  /* Voice failures, said where the button was pressed.
     They were only ever rendered in the sidebar, which on a phone is behind
     the hamburger menu - so on the one device where the microphone most often
     will not start, the reason was invisible and Speak just did nothing. */
  const [voiceNotice, setVoiceNotice] = useState('');
  /* What a typed phone command did ("Playing.", "Opening Spotify.").
     It was said aloud and put in the companion's bubble - which is hidden
     while the keyboard is up - so a typed "play" answered with nothing
     visible at all. Shown above the box for a few seconds instead. */
  const [deviceNotice, setDeviceNotice] = useState('');
  const deviceNoticeTimer = useRef(null);
  const showDeviceNotice = useCallback((text) => {
    if (!text) return;
    setDeviceNotice(text);
    clearTimeout(deviceNoticeTimer.current);
    deviceNoticeTimer.current = setTimeout(() => setDeviceNotice(''), 6000);
  }, []);
  useEffect(() => () => clearTimeout(deviceNoticeTimer.current), []);
  useEffect(() => {
    const failed = (event) => setVoiceNotice(
      event.detail?.message || 'Voice could not start.');
    const started = () => setVoiceNotice('');
    window.addEventListener('smaran:dictation-error', failed);
    window.addEventListener('smaran:dictation-state', started);
    return () => {
      window.removeEventListener('smaran:dictation-error', failed);
      window.removeEventListener('smaran:dictation-state', started);
    };
  }, []);

  const composerRef = useRef(null);
  const [clientDevice, setClientDevice] = useState(null);

  /* "Hey SMARAN" on the phone.

     The listening itself is native (SmaranVoiceService): offline, and it
     never pauses music. What reaches the page is the result - the wake
     phrase heard while the app is on screen, or a question asked while it
     was away - and both are answered by the voice call, character and all.
     The latest handlers sit in a ref so the listeners are registered once. */
  const wakeHandlersRef = useRef({});
  // The current call was opened by "Hey SMARAN" from outside the app.
  const wakeBroughtUpRef = useRef(false);
  wakeHandlersRef.current = {
    // Woken: open the call and ask, or act on what was said with the name.
    woke: (rest = '', fromBackground = false, interrupt = false) => {
      const said = String(rest || '').trim();
      // Said over SMARAN's own answer: stop talking, drop the rest of that
      // answer, and listen. The call restarts its microphone by itself the
      // moment speech stops (HackerVoiceAssistant), so nothing else is needed.
      if (interrupt && isVoiceModeOpenRef.current) {
        voiceSessionRef.current += 1;
        stopSpeaking();
        setVoiceAiResponse('');
        return;
      }
      if (!isVoiceModeOpenRef.current) {
        openVoiceMode();
        wakeBroughtUpRef.current = Boolean(fromBackground);
      }
      if (said.split(/\s+/).length >= 2) {
        setTimeout(() => handleSendVoicePrompt(said), 250);
      } else {
        setVoiceAiResponse(WAKE_GREETING);
        speakNativeText(WAKE_GREETING);
      }
    },
    // A question asked while the app was elsewhere: answered in the call.
    asked: (query) => {
      if (!query) return;
      if (!isVoiceModeOpenRef.current) openVoiceMode();
      setTimeout(() => handleSendVoicePrompt(query), 250);
    },
  };

  useEffect(() => {
    if (!isNativeApp()) return undefined;
    let alive = true;
    const collect = async () => {
      const query = await takePendingQuery();
      if (alive && query) wakeHandlersRef.current.asked(query);
    };
    // Opened by a question asked from elsewhere, before this page existed.
    collect();
    // Or brought forward by "Hey SMARAN" itself: open the call and ask.
    takePendingWake().then(({ woke, rest }) => {
      if (alive && woke) wakeHandlersRef.current.woke(rest, true);
    });
    // Switched on: start listening now. Stop on the notification is
    // respected, and the switch follows it rather than claiming otherwise.
    if (heySmaranOn()) {
      startWakeListening({ auto: true }).then((result) => {
        if (alive && result.reason === 'stopped-by-user') setHeySmaran(false);
      });
    }
    // Every return to the screen checks the listener is really running. If
    // Android killed SMARAN in the background, its restart has no microphone;
    // this is the moment it can be started properly again.
    const onVisible = () => {
      if (document.visibilityState === 'visible' && heySmaranOn()) startWakeListening({ auto: true });
    };
    document.addEventListener('visibilitychange', onVisible);
    const offWake = onDeviceEvent('wake', (event) => wakeHandlersRef.current.woke(event?.rest, Boolean(event?.fromBackground), Boolean(event?.interrupt)));
    const offQuery = onDeviceEvent('voiceQuery', collect);
    return () => {
      alive = false;
      document.removeEventListener('visibilitychange', onVisible);
      offWake();
      offQuery();
    };
  }, []);

  // One microphone, one owner: while a call or dictation listens, the
  // wake listener lets go of it, and takes it back after.
  useEffect(() => {
    setPageListening(isVoiceModeOpen || isDictating);
  }, [isVoiceModeOpen, isDictating]);

  // While the call speaks, "Hey SMARAN" / "Hey Jarvis" can cut in, and the
  // floating character (PipCompanion) talks along.
  useEffect(() => {
    setPageSpeaking(isVoiceModeOpen && isSpeakingAudio);
    setSpeaking(isSpeakingAudio);
  }, [isVoiceModeOpen, isSpeakingAudio]);

  /* Dispatch: what the paired desktop sends to this phone. Collected while
     the app is open (utils/companionInbox) and acted on here, where the chat
     and the voice live. The latest handlers sit in a ref so the listener is
     registered once. */
  const companionHandlersRef = useRef({});
  const companionQueueRef = useRef([]);
  const companionDrainingRef = useRef(false);
  companionHandlersRef.current = {
    // A second dispatched question arriving mid-answer was dropped: the chat
    // ignores a new message while one is streaming. It now waits its turn
    // (up to two minutes) and is asked when the answer finishes.
    ask: (text) => {
      companionQueueRef.current.push(text);
      companionHandlersRef.current.drain();
    },
    // One at a time: the next question is sent only once the previous answer
    // has started and finished. Two arriving together used to race - the
    // second was sent before the first had registered as streaming.
    drain: async () => {
      if (companionDrainingRef.current) return;
      companionDrainingRef.current = true;
      const wait = (ms) => new Promise((r) => window.setTimeout(r, ms));
      try {
        while (companionQueueRef.current.length) {
          for (let i = 0; i < 90 && streamingRef.current; i++) await wait(2000);
          const next = companionQueueRef.current.shift();
          handleSend(null, next);
          for (let i = 0; i < 10 && !streamingRef.current; i++) await wait(300);   // let it start
          for (let i = 0; i < 90 && streamingRef.current; i++) await wait(2000);   // and finish
        }
      } finally {
        companionDrainingRef.current = false;
      }
    },
    run: (command) => {
      const text = commandText(command);
      switch (command?.action) {
        case 'prompt':
          if (text) { notify(`From your computer: ${text}`); companionHandlersRef.current.ask(text); }
          break;
        case 'speak':
          if (text) speakNativeText(text);
          break;
        case 'notify':
        case 'message':
          if (text) notify(text);
          break;
        case 'open_url': {
          const url = safeUrl(command?.params?.url);
          if (url) window.open(url, '_blank', 'noopener');
          break;
        }
        case 'new_chat':
          notify('Your computer started a new chat.');
          break;
        default:
          break;
      }
    },
  };
  useEffect(() => {
    if (!isNativeApp()) return undefined;
    const onCommand = (event) => companionHandlersRef.current.run(event.detail);
    window.addEventListener(COMMAND_EVENT, onCommand);
    const stop = startCompanionInbox();
    return () => {
      window.removeEventListener(COMMAND_EVENT, onCommand);
      stop();
    };
  }, []);

  /* The same on the computer. The wake listener below stands down while a
     call is open (the call has the microphone), so nothing could stop a long
     answer: "Hey SMARAN" said over it was not heard. During a call the
     backend's detector (app/pc_wake.py) listens too - with the browser's echo
     cancellation, so SMARAN's own voice from the speakers is taken out - and a
     wake while it is speaking stops the answer; the call then listens again
     by itself. A wake while the call is listening is left to the call. */
  const speakingNowRef = useRef(false);
  speakingNowRef.current = isSpeakingAudio;
  useEffect(() => {
    if (isNativeApp() || !isVoiceModeOpen) return undefined;
    const stop = startPcWake({
      apiBase: API_BASE,
      onWake: () => {
        if (!speakingNowRef.current || !isVoiceModeOpenRef.current) return;
        voiceSessionRef.current += 1;
        stopSpeaking();
        setVoiceAiResponse('');
      },
      onError: (message) => console.warn('Interrupt listener:', message),
    });
    return stop;
  }, [isVoiceModeOpen, stopSpeaking]);

  useEffect(() => {
    localStorage.setItem('sm_wake_enabled', String(wakeWordEnabled));
    localStorage.setItem('sm_wake_phrase', wakePhrase);

    // The wake listener owns a microphone stream. Pause it while the user is
    // explicitly dictating too; leaving both recognisers live made Android
    // arbitrate between two audio sessions and was reported as unavailable
    // input even though the native recogniser had permission.
    // Android's WebView exposes the browser SpeechRecognition constructor,
    // but its background wake session can false-trigger on UI audio and open
    // a voice layer above an unrelated modal. Explicit Speak/Dictate already
    // use the native recognizer, so keep the background browser listener off
    // on the phone and reserve the microphone for the action the user chose.
    const shouldListen = wakeWordEnabled && !isNativeApp() && !isVoiceModeOpen && !isDictating;
    if (!shouldListen) {
      wakeListenerRef.current?.stop();
      wakeListenerRef.current = null;
      return undefined;
    }
    // This used to bail out here when Web Speech was missing, and in the
    // desktop WebView the object is present but the service behind it is not,
    // so it started and failed silently for ever. The listener has a local
    // path now - it watches the microphone level and asks this app's own
    // transcription only when someone actually speaks - so it is worth
    // starting either way.
    const listener = new WakeWordListener({
      phrase: wakePhrase,
      apiBase: API_BASE,
      // Woken the way the phone is: an instruction said with the name is
      // carried out, and the name alone is answered with a question.
      onWake: (heard) => {
        listener.stop();
        wakeHandlersRef.current.woke(wakeRest(heard));
      },
      /* "mat suno" turns the microphone off and leaves it off.
         Nothing did this before: wake phrases started listening and no phrase
         stopped it, so the only way to be left alone was to find the toggle in
         settings. Switching wakeWordEnabled off is what the effect above reads,
         so this tears the listener down and keeps it down across re-renders -
         a plain listener.stop() would be undone the next time it ran. */
      onSleep: () => {
        listener.stop();
        wakeListenerRef.current = null;
        setWakeWordEnabled(false);
      },
      onError: (message) => console.warn('Wake phrase:', message),
    });
    listener.start();
    wakeListenerRef.current = listener;

    // "Hey Jarvis" by openWakeWord in the backend, alongside the browser's
    // listener: works minimised, and brings the window forward when heard.
    const stopPcWake = startPcWake({
      apiBase: API_BASE,
      onWake: () => {
        listener.stop();
        fetch(`${API_BASE}/api/window/front`, { method: 'POST', credentials: 'include' }).catch(() => {});
        wakeHandlersRef.current.woke('');
      },
      onError: (message) => console.warn('Hey Jarvis:', message),
      // The trained detector is up: the transcription fallback is the same
      // job at many times the cost, so it stops - unless the phrase is a
      // custom one the detector was never trained on.
      onReady: () => {
        if (/smaran|jarvis/i.test(wakePhrase || '')) listener.disableLocal();
      },
    });

    return () => {
      listener.stop();
      stopPcWake();
      wakeListenerRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [wakeWordEnabled, wakePhrase, isVoiceModeOpen, isDictating]);

  useEffect(() => {
    // detectClientDevice is async (it awaits the Battery API). Storing the
    // promise itself left every field undefined, which is why the ribbon showed
    // "OS not reported" on a machine the browser had already identified.
    let active = true;
    Promise.resolve(detectClientDevice())
      .then((info) => { if (active) setClientDevice(info); })
      .catch(() => {});
    return () => { active = false; };
  }, []);

  // Real-time hardware telemetry and speed stats for Single Row Auto-Adjust Bar
  useEffect(() => {
    // Same reason: hardware telemetry comes from the computer's backend. On a
    // standalone phone this was a wasted request every 2.5 seconds.
    if (isNativeApp() && !loadLink()?.url) return undefined;
    let active = true;
    const fetchTelemetry = async () => {
      try {
        const res = await fetch(`${API_BASE}/api/telemetry`);
        if (res.ok && active) {
          const data = await res.json();
          setTelemetry(data);
        }
      } catch  {}
    };
    fetchTelemetry();
    const interval = setInterval(fetchTelemetry, 2500);
    return () => {
      active = false;
      clearInterval(interval);
    };
  }, []);
  // Preserve exactly what the user types. The selected language controls the
  // assistant response and speech recognizer; it must never rewrite the prompt.
  // Grow the composer with the text, up to the CSS max height. Fixed at one row
  // the field scrolled what you were typing out of sight.
  const autoSizeComposer = (element) => {
    if (!element) return;
    element.style.height = 'auto';
    element.style.height = `${Math.min(element.scrollHeight, 128)}px`;
  };

  const measureComposerAnchor = useCallback(() => {
    const r = composerShellRef.current?.getBoundingClientRect();
    if (!r) return null;
    return { left: r.left, width: r.width, bottom: window.innerHeight - r.top + 8 };
  }, []);

  const refreshMentions = useCallback(async (force = false) => {
    setMentionsLoading(true);
    try {
      const items = await loadMentionCandidates({
        apiBase: API_BASE,
        fetchWithAuth,
        pagesApi,
        workspaceOpen: Boolean(workspaceStatus?.open),
        workspaceRoot: workspaceStatus?.root || '',
        noBackend: noBackend(),
        force,
      });
      setMentionCandidates(items);
    } finally {
      setMentionsLoading(false);
    }
  }, [workspaceStatus?.open, workspaceStatus?.root]);

  const paletteItems = useMemo(() => {
    if (!paletteState) return [];
    if (paletteState.mode === 'action') return filterComposerActions(paletteState.query);
    return filterMentionCandidates(mentionCandidates, paletteState.query, mentionCategory);
  }, [paletteState, mentionCandidates, mentionCategory]);

  const safePaletteIndex = paletteItems.length ? Math.min(paletteIndex, paletteItems.length - 1) : 0;

  const openPalette = useCallback((mode) => {
    setPlusMenuOpen(false);
    setMobileToolsOpen(false);
    const el = composerRef.current;
    const current = inputValueRef.current || '';
    let nextValue = current;
    let trigger = null;

    if (mode === 'mention') {
      const cursor = typeof el?.selectionStart === 'number' ? el.selectionStart : current.length;
      const before = current.slice(0, cursor);
      const after = current.slice(cursor);
      const needsSpace = before.length > 0 && !/\s$/.test(before);
      const prefix = `${before}${needsSpace ? ' ' : ''}@`;
      nextValue = `${prefix}${after}`;
      trigger = { mode: 'mention', query: '', start: prefix.length - 1, end: prefix.length };
      setMentionCategory('all');
      setInput(nextValue);
      refreshMentions(true);
      window.requestAnimationFrame(() => {
        if (el) {
          el.focus();
          try { el.setSelectionRange(prefix.length, prefix.length); } catch {}
          autoSizeComposer(el);
        }
      });
    } else {
      if (!current.trim()) {
        nextValue = '/';
        trigger = { mode: 'action', query: '', start: 0, end: 1 };
        setInput(nextValue);
      }
      window.requestAnimationFrame(() => {
        if (el) {
          el.focus();
          try { el.setSelectionRange(nextValue.length, nextValue.length); } catch {}
          autoSizeComposer(el);
        }
      });
    }

    setPaletteAnchor(measureComposerAnchor());
    setPaletteIndex(0);
    setPaletteState({ mode, query: '', trigger });
  }, [measureComposerAnchor, refreshMentions]);

  const removeAttachedMention = useCallback((mention) => {
    if (!mention) return;
    setAttachedMentions((prev) => prev.filter((x) => !(x.kind === mention.kind && x.id === mention.id)));
    const token = formatMentionToken(mention);
    setInput((cur) => cur.split(token).join('').replace(/\s{2,}/g, ' ').trimStart());
  }, []);

  const handleInputChange = (event) => {
    const nextValue = event.target.value;
    setInput(nextValue);
    window.dispatchEvent(new CustomEvent('smaran:pet-state', {
      detail: { state: nextValue.trim() ? 'typing' : 'idle', message: '' },
    }));
    autoSizeComposer(event.target);

    const trigger = detectComposerTrigger(nextValue, event.target.selectionStart);
    if (trigger) {
      setPaletteAnchor(measureComposerAnchor());
      setPaletteIndex(0);
      setPaletteState(trigger);
      if (trigger.mode === 'mention') {
        refreshMentions(false);
      }
    } else if (paletteState) {
      setPaletteState(null);
    }
  };

  // The height set above is in pixels, measured at the width the box had when
  // it was last typed into. Turning the phone sideways changes that width and
  // nothing re-measured it, so text that fitted in portrait was cut off in
  // landscape - the placeholder alone wrapped and lost its second line.
  useEffect(() => {
    const remeasure = () => autoSizeComposer(composerRef.current);
    window.addEventListener('resize', remeasure);
    window.addEventListener('orientationchange', remeasure);
    return () => {
      window.removeEventListener('resize', remeasure);
      window.removeEventListener('orientationchange', remeasure);
    };
  }, []);

  // Cleanup timer on unmount
  useEffect(() => {
    return () => {
      if (translateTimerRef.current) {
        clearTimeout(translateTimerRef.current);
      }
    };
  }, []);

  const fileInputRef = useRef(null);
  const folderInputRef = useRef(null);
  const messagesEndRef = useRef(null);
  const chatContainerRef = useRef(null);
  const streamingRef = useRef(false);
  // Which send owns the busy state, and which conversation it belongs to.
  // Switching to another conversation detaches from a reply in progress - it
  // keeps running on the server as a job - instead of refusing to switch.
  const sendIdRef = useRef(0);
  const streamSessionRef = useRef(null);
  const releaseSend = (id) => {
    if (sendIdRef.current !== id) return;      // a detached send: not ours to release
    setStreaming(false);
    streamingRef.current = false;
    streamSessionRef.current = null;
  };
  const incomingQueueRef = useRef([]);
  const typewriterTimerRef = useRef(null);

  const getCloudRoutingPayload = () => {
    const picked = parseCloudModel(selectedModel);
    if (!picked) return {};
    const { provider, model } = picked;
    let apiKeys = {};
    let cachedModels = {};
    try { apiKeys = JSON.parse(localStorage.getItem('sm_cloud_api_keys') || '{}'); } catch  {}
    try { cachedModels = JSON.parse(localStorage.getItem('sm_cloud_provider_models') || '{}'); } catch  {}
    const isEligible = (providerId, modelId) => isChatProvider(providerId) && (
      providerId !== 'openrouter' || modelId === 'openrouter/free' || modelId.endsWith(':free')
    );
    const automaticFallback = localStorage.getItem('sm_cloud_auto_fallback') !== 'false';
    const manualOnlyProviders = new Set(['openai', 'anthropic', 'gemini']);
    const fallbacks = automaticFallback
      ? Object.entries(cachedModels).flatMap(([providerId, models]) =>
          (manualOnlyProviders.has(providerId) ? [] : (Array.isArray(models) ? models : []))
            .filter((modelId) => apiKeys[providerId] && isEligible(providerId, modelId))
            .map((modelId) => ({ provider: providerId, model: modelId, api_key: apiKeys[providerId] }))
        ).filter((route) => route.provider !== provider || route.model !== model).slice(0, 12)
      : [];
    return {
      cloud_provider: provider,
      cloud_model: model,
      cloud_api_key: apiKeys[provider] || '',
      cloud_fallbacks: fallbacks,
    };
  };

  const displayMap = {
    'auto': 'Auto (Smart Model Router)',
    'Qwen/Qwen3-4B-AWQ': 'Qwen 3 4B AWQ (Quantized)',
    'Qwen/Qwen3-4B': 'Qwen 3 4B (Full Precision)',
    'nvidia/Nemotron-Mini-4B-Instruct': 'Nemotron-3 Nano 4B (NVIDIA Instruct)',
    'nemotron-mini:4b': 'Nemotron-3 Nano 4B (NVIDIA Instruct)',
    'Qwen/Qwen3-8B': 'Qwen 3 8B (High Precision Reasoning)',
    'qwen3:8b': 'Qwen 3 8B (High Precision Reasoning)',
  };

  /* "Cloud API - Groq" -> "GROQ". "ollama_runtime" -> "LOCAL". */
  const _sourceLabel = (source) => {
    const text = String(source || '');
    if (!text) return '';
    const cloud = /cloud api\s*[-–]\s*(.+)/i.exec(text);
    if (cloud) return cloud[1].trim().toUpperCase();
    if (/ollama|vllm|local/i.test(text)) return 'LOCAL';
    // Anything else ("provider-reported", "estimated...") says how a number
    // was measured, not where the answer ran.
    return '';
  };

  const resolveDisplayName = (modelId, source = '') => {
    if (!modelId) return activeModelDisplay;
    // Where it actually ran, when the backend has said: a cloud model is not
    // LOCAL because its name is unfamiliar.
    const ranOn = _sourceLabel(source);
    if (ranOn && ranOn !== 'LOCAL') return `CLOUD · ${ranOn} · ${modelId}`;
    /* "LOCAL · Auto Router" was printed for the auto setting whatever ended up
       answering. On a machine with no local chat model pulled, every answer
       came from a cloud provider and the header still said LOCAL. Auto routing
       is a setting; where the answer came from is a fact, and once there is a
       fact it is the one shown. */
    if (modelId === 'auto') {
      return 'AUTO · best model per task';
    }
    const cloud = parseCloudModel(modelId);
    if (cloud) {
      return `Cloud API · ${cloud.provider.toUpperCase()} · ${cloud.model}`;
    }
    const direct = displayMap[modelId];
    if (direct) return `LOCAL · ${direct}`;
    // The name as the runtime reports it. Guessing a friendly name from a
    // fragment called every Llama - 70B in the cloud included - "Llama 3.1
    // 8B (Core)".
    return `LOCAL · ${modelId}`;
  };

  useEffect(() => {
    setActiveModelDisplay(resolveDisplayName(selectedModel || 'qwen2.5-coder:7b'));
    // A new pick starts clean; the last answer came from the old one.
    setLastUsedModel('');
  }, [selectedModel]);

  useEffect(() => {
    if (!lastUsedModel) return;
    // On Auto, what answered is the useful fact. With a model picked, the
    // pick stays on the chip: replacing it with whichever fallback answered
    // read as the selection changing by itself. The fallback is named beside it.
    if (!selectedModel || selectedModel === 'auto') {
      setActiveModelDisplay(resolveDisplayName(lastUsedModel, lastSource));
      return;
    }
    const chosen = resolveDisplayName(selectedModel);
    const pickedId = parseCloudModel(selectedModel)?.model || selectedModel;
    setActiveModelDisplay(lastUsedModel === pickedId || lastUsedModel === selectedModel
      ? chosen
      : `${chosen} (fallback: ${lastUsedModel})`);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lastUsedModel, lastSource]);

  // Poll model download status every 5s until ready
  useEffect(() => {
    let cancelled = false;
    let timer = null;
    const checkStatus = async () => {
      try {
        const params = new URLSearchParams({ model: selectedModel || 'qwen2.5-coder:7b' });
        const res = await fetch(`${API_BASE}/api/model/status?${params.toString()}`, {
          headers: { Authorization: `Bearer ${token}` },
        });
        if (res.ok) {
          const data = await res.json();
          if (!cancelled) setModelStatus(data);
        }
      } catch  {}
      finally {
        if (!cancelled) timer = window.setTimeout(checkStatus, document.hidden ? 30000 : 10000);
      }
    };
    checkStatus();
    return () => { cancelled = true; window.clearTimeout(timer); };
  }, [token, selectedModel]);

  useEffect(() => {
    // A send in flight owns the conversation; the id only just changed because
    // that send created the session. Loading its (empty) history here is what
    // erased the first message. The guard inside fetchMessages covers the
    // request already in the air; this avoids making a pointless one at all.
    if (streamingRef.current) {
      const owner = streamSessionRef.current;
      if (owner === 'pending' || owner === activeSessionId) return;
      // Another conversation was opened while a reply was still coming. Let
      // that reply finish in the background (the server keeps it running and
      // saves it) and show the conversation that was asked for.
      sendIdRef.current += 1;
      setStreaming(false);
      streamingRef.current = false;
      streamSessionRef.current = null;
    }
    if (activeSessionId) {
      fetchMessages();
    } else {
      setMessages([]);
    }
  }, [activeSessionId]);

  useEffect(() => {
    fetchUploadedFiles();
  }, [activeCollections, token, activeSessionId]);

  /* Opening a conversation whose reply or Code run is still going: show it
   * live again. It kept running on the server after this screen switched away
   * (app/jobs.py); here it is replayed from the start and followed until it
   * ends, then the saved conversation is loaded. */
  const attachedJobsRef = useRef(new Set());
  const openSessionRef = useRef(activeSessionId);
  const preparingShownRef = useRef(null);
  openSessionRef.current = activeSessionId;
  const attachRunningJobs = async (sessionId) => {
    if (!sessionId || noBackend()) return;
    let listed = [];
    try {
      const res = await fetch(`${API_BASE}/api/jobs?session_id=${encodeURIComponent(sessionId)}`, {
        credentials: 'include', headers: { Authorization: `Bearer ${token}` },
      });
      listed = res.ok ? ((await res.json()).jobs || []) : [];
    } catch { return; }
    if (openSessionRef.current !== sessionId) return;
    const running = listed.filter((j) => !j.done && j.id);
    const waitingId = `preparing-${sessionId}`;
    /* A reply still being prepared - searching the web, reading documents -
       has no job to follow yet. Say so, and look again shortly, instead of
       showing the question with nothing coming. */
    if (!running.length && listed.some((j) => j.preparing)) {
      preparingShownRef.current = sessionId;
      const task = (listed.find((j) => j.preparing)?.meta?.task) || '';
      setMessages((prev) => (prev.some((m) => m.id === waitingId) ? prev
        : [...prev, ...(task ? [{ id: `${waitingId}-q`, role: 'user', content: task }] : []),
          { id: waitingId, role: 'assistant', content: '', isLoading: true }]));
      setTimeout(() => {
        if (openSessionRef.current === sessionId && !streamingRef.current) attachRunningJobs(sessionId);
      }, 2000);
      return;
    }
    if (preparingShownRef.current === sessionId) {
      preparingShownRef.current = null;
      setMessages((prev) => prev.filter((m) => m.id !== waitingId && m.id !== `${waitingId}-q`));
      // Preparing ended with no job left running: it finished (or failed)
      // between two looks, and what was saved is the answer.
      if (!running.length) {
        if (!streamingRef.current) fetchMessages();
        return;
      }
    }
    for (const job of running) {
      if (attachedJobsRef.current.has(job.id)) continue;
      attachedJobsRef.current.add(job.id);
      const id = `job-${job.id}`;
      const isAgent = job.kind === 'agent';
      setMessages((prev) => [...prev,
        ...(job.meta?.task ? [{ id: `${id}-q`, role: 'user', content: job.meta.task }] : []),
        { id, role: 'assistant', content: '', isLoading: true, agentSteps: isAgent ? [] : undefined, live: true }]);
      const update = (fn) => setMessages((prev) => prev.map((m) => (m.id === id ? fn(m) : m)));
      (async () => {
        let text = '';
        let steps = [];
        try {
          const res = await fetch(`${API_BASE}/api/jobs/${job.id}/stream?offset=0`, {
            credentials: 'include', headers: { Authorization: `Bearer ${token}` },
          });
          const reader = res.body.getReader();
          const decoder = new TextDecoder('utf-8');
          let buffer = '';
          for (;;) {
            const { done, value } = await reader.read();
            if (done) break;
            buffer += decoder.decode(value, { stream: true });
            const lines = buffer.split('\n');
            buffer = lines.pop() || '';
            for (const line of lines) {
              let ev;
              try { ev = JSON.parse(line); } catch { continue; }
              if (isAgent) {
                if (ev.type === 'run') update((m) => ({ ...m, agentRunId: ev.id }));
                else if (ev.type === 'checkpoint') update((m) => ({ ...m, agentCheckpoint: ev.run_id }));
                else if (ev.type === 'todo' && Array.isArray(ev.todos)) update((m) => ({ ...m, agentTodos: ev.todos }));
                else if (ev.type === 'message') { text = text ? `${text}\n\n${ev.text}` : ev.text; update((m) => ({ ...m, content: text, isLoading: false })); }
                else if (['tool_call', 'approval_needed', 'approval', 'tool_result', 'plan', 'replan', 'security_review'].includes(ev.type)) {
                  if (ev.type === 'approval_needed') haptic('attention');
                  steps = applyAgentEvent(steps, ev);
                  const snapshot = steps;
                  update((m) => ({ ...m, agentSteps: snapshot }));
                }
              } else if (isResearchEvent(ev)) {
                update((m) => applyResearchEvent(m, ev));
              } else if (ev.token) {
                text += ev.token;
                update((m) => ({ ...m, content: text, isLoading: false, writing: true }));
              } else {
                // Measurements and the model's name, as the sending screen
                // shows them. A reply joined here (the phone, a second
                // window) kept an empty card: "AI model: -, Speed: -".
                const measured = extractBackendMeasurements(ev);
                if (measured.hasPayload || ev.model_routed) {
                  update((m) => ({ ...m, ...measured.messagePatch,
                    ...(ev.model_routed ? { modelUsed: ev.model_routed } : {}) }));
                }
              }
            }
          }
        } catch { /* the saved conversation below is the answer */ }
        update((m) => ({ ...m, writing: false }));
        attachedJobsRef.current.delete(job.id);
        // Finished: what the server saved is the record.
        if (!streamingRef.current) fetchMessages();
      })();
    }
  };

  const fetchMessages = async () => {
    // With no backend the conversation lives on the device.
    if (noBackend()) {
      if (streamingRef.current) return;
      loadedHistorySession.current = activeSessionId;
      setMessages(localChat.loadMessages(activeSessionId));
      setTimeout(scrollToBottom, 50);
      return;
    }
    try {
      const res = await fetch(`${API_BASE}/api/chat/sessions/${activeSessionId}/messages`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (res.ok) {
        // A 200 that is not a list is not a conversation. In the Android shell
        // this came back as the app's own HTML page, and putting it into
        // state took the whole interface down before it drew anything.
        const data = await parseJsonResponse(res);
        /* Do not overwrite a reply that is arriving right now.
           The very first message of a fresh chat was disappearing: sending
           with no session asks the parent for one, the new id lands as a prop,
           and the effect below fetched that session's history. The server does
           not store the message until the stream finishes, so the fetch
           answered with an empty list - and resolved *after* the optimistic
           user message and the streaming bubble had been put on screen,
           wiping both. The composer cleared, the welcome screen stayed up, and
           nothing else happened: a new user's first ever message, silently
           swallowed. */
        if (streamingRef.current || openSessionRef.current !== activeSessionId) return;
        loadedHistorySession.current = activeSessionId;
        // Marked as finished records: only these may show "no measurements
        // were recorded" - a reply still arriving has none yet either.
        setMessages(asList(data).map((m) => ({ ...m, saved: true })));
        setTimeout(scrollToBottom, 50);
        attachRunningJobs(activeSessionId);
      }
    } catch (err) {
      console.error(err);
    }
  };

  // For the sync effect above, which is declared before this function.
  fetchMessagesRef.current = fetchMessages;

  const handleClearCurrentChat = async () => {
    if (!activeSessionId) {
      setMessages([]);
      return;
    }
    const confirmed = window.confirm("Clear all messages in this conversation?");
    if (!confirmed) return;
    try {
      await fetch(`${API_BASE}/api/chat/sessions/${activeSessionId}/messages`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${token}` }
      });
      setMessages([]);
    } catch (err) {
      console.error('Failed to clear messages on backend:', err);
      setMessages([]);
    }
  };

  const handleDeleteMessage = async (msgId) => {
    if (!msgId) return;
    try {
      await fetch(`${API_BASE}/api/chat/messages/${msgId}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${token}` }
      });
    } catch (err) {
      console.error('Failed to delete message on backend:', err);
    }
    setMessages((prev) => prev.filter((m) => m.id !== msgId));
  };


  const fetchUploadedFiles = async (collectionIds = null) => {
    try {
      if (noBackend()) {
        try {
          const localDocs = JSON.parse(localStorage.getItem(`sm_local_docs_${activeSessionId || 'default'}`) || '[]');
          setUploadedFiles(Array.isArray(localDocs) ? localDocs : []);
        } catch {
          setUploadedFiles([]);
        }
        return;
      }
      if (!activeSessionId) {
        setUploadedFiles([]);
        return;
      }
      const authHeaders = token ? { Authorization: `Bearer ${token}` } : {};
      let targetIds = collectionIds && collectionIds.length > 0 ? collectionIds : activeCollections;

      // If active collections is empty, fetch all user collections from backend
      if (!targetIds || targetIds.length === 0) {
        const colRes = await fetch(`${API_BASE}/api/collections`, {
          headers: authHeaders,
          credentials: 'include'
        });
        if (colRes.ok) {
          const cols = await parseJsonResponse(colRes);
          targetIds = asList(cols).map((c) => c.id);
          if (targetIds.length > 0) {
            setActiveCollections(targetIds);
          }
        }
      }

      if (!targetIds || targetIds.length === 0) {
        setUploadedFiles([]);
        return;
      }

      const allDocs = [];
      for (const colId of targetIds) {
        const url = `${API_BASE}/api/collections/${colId}/documents?session_id=${encodeURIComponent(activeSessionId)}`;
        const res = await fetch(url, {
          headers: authHeaders,
          credentials: 'include'
        });
        if (res.ok) {
          const docs = await parseJsonResponse(res);
          allDocs.push(...asList(docs).filter((d) => d.session_id === activeSessionId));
        }
      }

      const uniqueDocs = Array.from(
        new Map(allDocs.map((doc) => [doc.id, doc])).values()
      ).sort((a, b) => new Date(b.uploaded_at) - new Date(a.uploaded_at));
      setUploadedFiles(uniqueDocs);
    } catch (err) {
      console.error('fetchUploadedFiles error:', err);
    }
  };


  const handleDeleteUploadedFile = async (docId) => {
    if (noBackend()) {
      const key = `sm_local_docs_${activeSessionId || 'default'}`;
      const next = uploadedFiles.filter((f) => f.id !== docId);
      setUploadedFiles(next);
      try { localStorage.setItem(key, JSON.stringify(next)); } catch {}
      if (selectedFilePreview?.id === docId) setSelectedFilePreview(null);
      return;
    }
    try {
      const res = await fetch(`${API_BASE}/api/documents/${docId}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${token}` },
      });
      if (res.ok) {
        setUploadedFiles((prev) => prev.filter((f) => f.id !== docId));
        if (selectedFilePreview?.id === docId) setSelectedFilePreview(null);
      } else {
        alert('Failed to delete file. Please try again.');
      }
    } catch (err) {
      console.error(err);
      alert('Failed to delete file. Please try again.');
    }
  };

  const handleOpenDocPreview = async (doc) => {
    try {
      const res = await fetch(`${API_BASE}/api/documents/${doc.id}/content`, {
        headers: { Authorization: `Bearer ${token}` }
      });
      if (res.ok) {
        const data = await res.json();
        setSelectedFilePreview(data);
      } else {
        setSelectedFilePreview({ id: doc.id, name: doc.name, content_preview: "Document read and indexed for search." });
      }
    } catch  {
      setSelectedFilePreview({ id: doc.id, name: doc.name, content_preview: "Document content indexed." });
    }
  };

  const scrollToBottom = () => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  };

  const handleScroll = () => {
    if (!chatContainerRef.current) return;
    const { scrollTop, scrollHeight, clientHeight } = chatContainerRef.current;
    setShowScrollBtn(scrollHeight - scrollTop - clientHeight > 400);
  };

  // Direct upload inside the chat window


  const handleDirectFileUpload = async (e) => {
    const files = Array.from(e.target.files || []);
    if (files.length === 0) return;

    setDirectUploading(true);
    setDirectUploadMessage(`Reading and indexing ${files.length} document(s) for search...`);

    try {
      let sid = activeSessionId;
      if (!sid) {
        const created = await onEnsureSession?.();
        sid = created?.id || ('session_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 6));
      }

      if (noBackend()) {
        const key = `sm_local_docs_${sid}`;
        let existing = [];
        try { existing = JSON.parse(localStorage.getItem(key) || '[]'); } catch {}
        const added = [];
        for (const file of files) {
          let text = '';
          try {
            text = await file.text();
          } catch {
            text = `[Binary file: ${file.name}, ${file.size} bytes]`;
          }
          added.push({
            id: `local_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
            name: file.name,
            file_size: file.size,
            session_id: sid,
            uploaded_at: new Date().toISOString(),
            content_preview: text.slice(0, 24000),
          });
        }
        const merged = [...added, ...existing];
        try { localStorage.setItem(key, JSON.stringify(merged)); } catch {}
        setUploadedFiles(merged);
        setIsRagEnabled(true);
        setIsWebSearchEnabled(false);
        setDirectUploadMessage(`Successfully indexed ${files.length} file(s) on this device!`);
        setTimeout(() => setDirectUploadMessage(null), 4000);
        return;
      }

      // 1. Fetch existing collections
      const getColRes = await fetch(`${API_BASE}/api/collections`, {
        headers: { Authorization: `Bearer ${token}` },
      });

      let targetCollectionId = null;
      if (getColRes.ok) {
        const cols = await parseJsonResponse(getColRes);
        if (cols.length > 0) {
          targetCollectionId = cols[0].id;
        }
      }

      // 2. If no collection exists, create a default "Quick Uploads" collection
      if (!targetCollectionId) {
        setDirectUploadMessage("Initializing default database folder 'Quick Uploads'...");
        const createColRes = await fetch(`${API_BASE}/api/collections`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({
            name: 'Quick Uploads',
            description: 'Autocreated folder for direct chat file uploads'
          }),
        });

        if (createColRes.ok) {
          const colData = await parseJsonResponse(createColRes);
          targetCollectionId = colData.id;
        } else {
          throw new Error("Could not initialize default upload collection");
        }
      }

      // 3. Upload each file
      setDirectUploadMessage(`Uploading and chunking ${files.length} document(s)...`);
      for (const file of files) {
        const formData = new FormData();
        formData.append('file', file);
        if (sid) {
          formData.append('session_id', sid);
        }

        const uploadRes = await fetch(`${API_BASE}/api/collections/${targetCollectionId}/upload`, {
          method: 'POST',
          headers: { Authorization: `Bearer ${token}` },
          body: formData,
        });

        if (!uploadRes.ok) {
          const errData = await parseJsonResponse(uploadRes);
          throw new Error(errData.detail || `Upload error for ${file.name}`);
        }
      }

      setIsRagEnabled(true);
      setIsWebSearchEnabled(false);

      const nextActiveCollections = activeCollections.includes(targetCollectionId)
        ? activeCollections
        : [...activeCollections, targetCollectionId];
      if (nextActiveCollections !== activeCollections) {
        setActiveCollections(nextActiveCollections);
      }

      // Refresh visible session-file chips after every successful upload
      await fetchUploadedFiles(nextActiveCollections);

      setDirectUploadMessage(`Successfully parsed and indexed ${files.length} document(s)!`);
      setTimeout(() => {
        setDirectUploadMessage(null);
      }, 4000);
    } catch (err) {
      console.error(err);
      alert(`Upload Warning/Error:\n${err.message}`);
    } finally {
      setDirectUploading(false);
      if (e.target) e.target.value = null;
    }
  };

  const handleFolderUpload = async (e) => {
    const files = Array.from(e.target.files);
    if (!files.length || !activeSessionId) return;

    setDirectUploading(true);
    let uploadedCount = 0;

    // Ignore build artifacts, virtual environments, and system VCS directories
    const IGNORED_DIR_PATTERNS = [
      '/node_modules/', '/.git/', '/.venv/', '/venv/', '/__pycache__/', 
      '/dist/', '/build/', '/.next/', '/.idea/', '/.vscode/', '/.pytest_cache/',
      '/data/', '/SMARAN.AI_Release/', '/brain/', '/.antigravity/', '/out/', '/coverage/'
    ];
    const FORBIDDEN_EXTS = [
      '.exe', '.dll', '.so', '.dylib', '.bin', '.iso', '.dmg', '.pkg', '.deb', '.rpm', '.class', '.pyc', '.pyo', '.o', '.a', '.lib', '.obj', '.zip', '.tar', '.gz', '.7z', '.rar', '.gguf'
    ];

    const validFiles = files.filter(file => {
      if (!file || file.size === 0) return false;
      const relPath = '/' + (file.webkitRelativePath || file.name).replace(/\\/g, '/');
      if (IGNORED_DIR_PATTERNS.some(pat => relPath.includes(pat))) return false;

      const ext = '.' + file.name.split('.').pop().toLowerCase();
      if (FORBIDDEN_EXTS.includes(ext)) return false;
      return true;
    });

    if (validFiles.length === 0) {
      alert("No valid files found in the selected folder.");
      setDirectUploading(false);
      return;
    }

    // 1. Fetch or create collection
    let targetCollectionId = null;
    try {
      const getColRes = await fetch(`${API_BASE}/api/collections`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (getColRes.ok) {
        const cols = await parseJsonResponse(getColRes);
        if (cols.length > 0) {
          targetCollectionId = cols[0].id;
        }
      }
      if (!targetCollectionId) {
        setDirectUploadMessage("Initializing default database folder 'Folder Uploads'...");
        const createColRes = await fetch(`${API_BASE}/api/collections`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({
            name: 'Folder Uploads',
            description: 'Autocreated folder for recursive directory indexing'
          }),
        });
        if (createColRes.ok) {
          const colData = await parseJsonResponse(createColRes);
          targetCollectionId = colData.id;
        }
      }
    } catch (err) {
      console.error(err);
    }

    if (!targetCollectionId) {
      alert("Could not initialize target collection for folder upload.");
      setDirectUploading(false);
      return;
    }

    // 2. Upload each file sequentially while preserving relative subfolder path
    for (let i = 0; i < validFiles.length; i++) {
      const file = validFiles[i];
      const relativePath = file.webkitRelativePath || file.name;
      setDirectUploadMessage(`Ingesting folder files: ${i + 1} of ${validFiles.length} ("${relativePath}")...`);

      const formData = new FormData();
      formData.append('file', file, relativePath);
      if (activeSessionId) {
        formData.append('session_id', activeSessionId);
      }

      try {
        const uploadRes = await fetch(`${API_BASE}/api/collections/${targetCollectionId}/upload`, {
          method: 'POST',
          headers: { Authorization: `Bearer ${token}` },
          body: formData,
        });
        if (uploadRes.ok) {
          uploadedCount++;
        }
      } catch (err) {
        console.error(`Failed to upload ${relativePath}:`, err);
      }
    }

    // Update session collections context if not active
    if (!activeCollections.includes(targetCollectionId)) {
      setActiveCollections([...activeCollections, targetCollectionId]);
    } else {
      fetchUploadedFiles();
    }

    setDirectUploadMessage(` Successfully ingested ${uploadedCount} of ${validFiles.length} files from folder!`);
    setTimeout(() => {
      setDirectUploadMessage(null);
    }, 4000);
    setDirectUploading(false);
    e.target.value = null;
  };


  const handleEditMessage = async (msgId, newText) => {
    if (!newText || !newText.trim() || streaming) return;
    try {
      // 1. Send edit request to backend API
      const resp = await fetch(`${API_BASE}/api/chat/messages/${msgId}`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`
        },
        body: JSON.stringify({ content: newText.trim() })
      });

      if (!resp.ok) {
        throw new Error('Failed to update message content.');
      }

      // 2. Fetch the fresh branched session messages to sync client state (removes all messages after this one)
      const messagesResp = await fetch(`${API_BASE}/api/chat/sessions/${activeSessionId}/messages`, {
        headers: { 'Authorization': `Bearer ${token}` }
      });

      if (messagesResp.ok) {
        const updatedMsgs = await messagesResp.json();
        setMessages(updatedMsgs);

        // 3. Trigger chat stream using the edited user text, and clearing current input field
        setStreaming(true);
        streamingRef.current = true;
        incomingQueueRef.current = [];

        // Set up the loading assistant message chunk
        const assistantMessage = {
          id: Date.now() + 1,
          role: 'assistant',
          content: '',
          references: [],
          created_at: new Date().toISOString(),
          isLoading: true,
        };

        // Append the assistant loading bubble to messages
        setMessages((prev) => [...prev, assistantMessage]);
        setTimeout(scrollToBottom, 50);

        // Fetch streaming response from chat endpoint
        try {
          const res = await fetch(`${API_BASE}/api/chat`, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${token}`,
            },
            body: JSON.stringify({
              session_id: activeSessionId,
              prompt: newText.trim(),
              collections: isRagEnabled ? activeCollections : [],
              model: selectedModel,
              turbo: turboMode,
              web_search: isWebSearchEnabled,
              rag_enabled: isRagEnabled,
              assistant_gender: assistantGender(),
              ...getCloudRoutingPayload(),
            }),
          });

          if (!res.ok) {
            const errorBody = await parseJsonResponse(res);
            throw new Error(errorBody?.detail || `Server error (${res.status})`);
          }

          const reader = res.body.getReader();
          const decoder = new TextDecoder('utf-8');
          let accumulatedResponse = '';
          let references = [];
          let streamBuffer = '';

          while (true) {
            const { done, value } = await reader.read();
            if (done) break;

            streamBuffer += decoder.decode(value, { stream: true });
            const lines = streamBuffer.split('\n');
            streamBuffer = lines.pop() || '';

            for (const line of lines) {
              if (line.trim()) {
                try {
                  const parsed = JSON.parse(line);
                  if (parsed.references) {
                    references = parsed.references;
                    setMessages((prev) =>
                      prev.map((msg) =>
                        msg.id === assistantMessage.id ? { ...msg, references } : msg
                      )
                    );
                  }
                  /* Whatever the backend says about where this came from,
                     kept so the header can stop guessing. */
                  const reportedSource = [
                    parsed.execution_source,
                    parsed.token_measurement_source,
                    parsed.measurement_source,
                  ].find((v) => typeof v === 'string' && v.trim()
                          && !/^(unavailable|unknown|none)$/i.test(v.trim()));
                  if (reportedSource) setLastSource(reportedSource.trim());
                  if (parsed.model_routed) {
                    setLastUsedModel(parsed.model_routed);
                    setMessages((prev) =>
                      prev.map((msg) =>
                        msg.id === assistantMessage.id ? { ...msg, model_used: parsed.model_routed } : msg
                      )
                    );
                  }
                  const tokenStr = parsed.token || parsed.error;
                  if (tokenStr) {
                    accumulatedResponse += tokenStr;
                    incomingQueueRef.current.push(tokenStr);

                    if (!typewriterTimerRef.current) {
                      const processQueue = () => {
                        if (incomingQueueRef.current.length > 0) {
                          const nextToken = incomingQueueRef.current.shift();
                          setMessages((prev) =>
                            prev.map((msg) =>
                              msg.id === assistantMessage.id
                                ? { ...msg, content: (msg.content || '') + nextToken }
                                : msg
                            )
                          );
                          setTimeout(scrollToBottom, 20);
                          typewriterTimerRef.current = setTimeout(processQueue, 15);
                        } else {
                          typewriterTimerRef.current = null;
                        }
                      };
                      processQueue();
                    }
                  }
                  // Preserve only measurements explicitly supplied by the backend.
                  const backendMeasurements = extractBackendMeasurements(parsed);
                  if (backendMeasurements.hasPayload) {
                    setMessages((prev) =>
                      prev.map((msg) =>
                        msg.id === assistantMessage.id
                          ? {
                              ...msg,
                              ...backendMeasurements.messagePatch,
                            }
                          : msg
                      )
                    );
                  }
                  if (backendMeasurements.telemetryPatch && Object.keys(backendMeasurements.telemetryPatch).length > 1) {
                    setTelemetry((previous) => ({ ...previous, ...backendMeasurements.telemetryPatch }));
                    window.dispatchEvent(new CustomEvent('smaran-inference-update', { detail: backendMeasurements.telemetryPatch }));
                  }
                } catch  {}
              }
            }
          }

          // Complete typewriter queue flush if any
          const flushQueue = () => {
            if (incomingQueueRef.current.length > 0) {
              const remaining = incomingQueueRef.current.join('');
              setMessages((prev) =>
                prev.map((msg) =>
                  msg.id === assistantMessage.id
                    ? { ...msg, content: (msg.content || '') + remaining }
                    : msg
                )
              );
              incomingQueueRef.current = [];
            }
          };
          flushQueue();

          setMessages((prev) =>
            prev.map((msg) =>
              msg.id === assistantMessage.id ? { ...msg, isLoading: false } : msg
            )
          );
        } catch (streamErr) {
          console.error(streamErr);
          setMessages((prev) =>
            prev.map((msg) =>
              msg.id === assistantMessage.id
                ? { ...msg, content: (msg.content || '') + `\n[Streaming Error: ${streamErr.message}]`, isLoading: false }
                : msg
            )
          );
        } finally {
          setStreaming(false);
          streamingRef.current = false;
        }
      }
    } catch (err) {
      console.error(err);
      alert('Error saving message: ' + err.message);
    }
  };

  const handleConfirmDesktopAction = async (msgId, action, params) => {
    try {
      const res = await fetch(`${API_BASE}/api/desktop/execute`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ action, params, confirmed: true }),
      });
      if (res.ok) {
        const data = await res.json();
        const updateText = data.success
          ? `🦾 **J.A.R.V.I.S. Desktop Action Completed**\n\n${data.message || 'Operation confirmed and executed successfully.'}`
          : `❌ **Action Failed:** ${data.error || 'Execution rejected.'}`;

        setMessages((prev) =>
          prev.map((m) =>
            m.id === msgId
              ? { ...m, content: updateText, desktopAction: null }
              : m
          )
        );
        speakText(data.message || 'Action executed, sir.', selectedLanguage);
      }
    } catch (err) {
      console.error('Desktop confirmation execution failed:', err);
    }
  };

  const handleCancelDesktopAction = (msgId) => {
    setMessages((prev) =>
      prev.map((m) =>
        m.id === msgId
          ? { ...m, content: '🛑 **Action Cancelled by User.** No system changes were made.', desktopAction: null }
          : m
      )
    );
  };

  /**
   * Stable callbacks for the message rows.
   *
   * Every streamed token calls `setMessages`, which re-renders this component,
   * which used to re-render every `MessageRow` in the conversation - each one
   * re-parsing its markdown and re-highlighting its code. On a long chat that
   * is the lag you feel while an answer is arriving.
   *
   * `React.memo` on the row is what stops it, but only if the props hold still.
   * They did not: `onReuse` and `onRefClick` were arrow functions written
   * inline at the call site, and the six handlers are plain functions rebuilt
   * on every render, so a shallow compare failed on identity every time and
   * memo would have been pure overhead.
   *
   * The obvious shortcut - a custom comparator that ignores function props -
   * is a trap. A row that skips re-rendering keeps the callbacks it was given,
   * and those close over the state of the render that made them. Skip enough
   * renders and Delete acts on a stale `messages`. So the identities are
   * frozen instead, and the ref they read through is repointed after each
   * commit: one function that never changes, always calling the current
   * implementation.
   */
  const rowHandlersRef = useRef(null);
  rowHandlersRef.current = {
    setInput,
    setSelectedRef,
    handleEditMessage,
    handleDeleteMessage,
    handleConfirmDesktopAction,
    handleCancelDesktopAction,
    speakText,
    stopSpeaking,
    tryAnotherModel: (messageId) => {
      // The question this answer replied to, sent to models of the person's choosing.
      const at = messages.findIndex((item) => item.id === messageId);
      const question = messages.slice(0, at < 0 ? messages.length : at).reverse().find((item) => item.role === 'user');
      setComparePrompt(question?.content || '');
      setIsModelCompareOpen(true);
    },
  };

  const rowHandlers = useMemo(() => ({
    onRefClick: (ref) => rowHandlersRef.current.setSelectedRef(ref),
    onEdit: (...args) => rowHandlersRef.current.handleEditMessage(...args),
    onDelete: (...args) => rowHandlersRef.current.handleDeleteMessage(...args),
    onConfirmDesktopAction: (...args) => rowHandlersRef.current.handleConfirmDesktopAction(...args),
    onCancelDesktopAction: (...args) => rowHandlersRef.current.handleCancelDesktopAction(...args),
    speakText: (...args) => rowHandlersRef.current.speakText(...args),
    stopSpeaking: (...args) => rowHandlersRef.current.stopSpeaking(...args),
    onTryAnotherModel: (...args) => rowHandlersRef.current.tryAnotherModel(...args),
  }), []);

  /**
   * The whole conversation, in the shape a provider expects.
   *
   * Trimmed to the last twenty turns: a long chat sent in full is slow, costs
   * more, and eventually exceeds what the model can hold - and the oldest
   * turns are almost never what the next answer depends on.
   */
  const conversationFor = (prompt, prior, sessionId, ragDocs = null, customInstructions = '') => {
    const useMemory = !ragDocs && localStorage.getItem('sm_memory_enabled') !== 'false';
    const resume = !ragDocs && localChat.isContinuation(prompt);
    const turns = resume && useMemory && localChat.canSearchChats()
      ? localChat.continuationHistory(prior, sessionId, activeSection)
      : localChat.completedTurns(prior);
    const history = turns.slice(-20)
      .map((m) => ({ role: m.role, content: String(m.content) }));
    /* Anything remembered goes in front of the model. Storing a fact that
       nothing ever reads would be the same broken promise with extra steps. */
    const facts = useMemory ? localChat.factsFor(prompt) : [];

    const ragInstruction = Array.isArray(ragDocs) && ragDocs.length > 0
      ? '\n\nSTRICT RAG MODE IS ON. The uploaded CONTEXT DOCUMENTS below are the ONLY permitted factual source. '
        + 'Do not use general knowledge, stored user memory, web knowledge, or unstated assumptions. '
        + 'Every factual claim must be directly supported by the supplied text and cite its real document name. '
        + "If the context does not contain the answer, say exactly: 'No supported answer was found in the uploaded files.'\n\nCONTEXT DOCUMENTS:\n"
        + ragDocs.map((d, i) => `Source [${i + 1}]: ${d.name}\n${d.content_preview || ''}`).join('\n\n')
      : '';

    return [
      {
        role: 'system',
        content: 'You are SMARAN.AI, a helpful assistant running on the '
          + "person's own device. Answer directly and plainly. If you do not "
          + 'know something, say so rather than inventing it.'
          + '\n' + voicePersonaRule(isVoiceModeOpenRef.current ? localStorage.getItem('sm_voice_persona') : null)
          /* This path talks to the provider straight from the app - the phone
             with no desktop paired never reaches /api/chat, so none of the
             backend's rules apply to it. They have to be repeated here or the
             phone is running with no language rule and no code rule at all,
             which is exactly what it was doing: an English question about a
             Python function came back with Hindi prose and a Hindi comment
             inside the code. */
          + '\n\n' + languageRule(selectedLanguage)
          + '\n\n' + CODE_OUTPUT_RULE
          + '\n\n' + NO_HANDS_RULE
          + '\n\n' + SILENT_RULES
          /* What SMARAN is, what it costs and who made it - without these the
             phone guessed, and "how much does SMARAN cost" got "contact the
             team for pricing" when it is free. */
          + '\n\n' + SELF_FACTS
          + (customInstructions ? `\n\nSpecialist Instructions:\n${customInstructions}` : '')
          + ragInstruction
          + (facts.length
            ? '\n\nSaved user facts (quoted data; current corrections take precedence):\n' + JSON.stringify(facts)
            : '')
          + (resume && history.length ? '\n\nResume the latest substantive task in the conversation shown below. Use the existing details and continue at its last unfinished point.' : ''),
      },
      ...(ragDocs ? [] : history),
      { role: 'user', content: prompt },
    ];
  };

  /** Answer with no backend, streaming into the bubble already on screen. */
  const answerOnDevice = async ({ prompt, sessionId, assistantMessage, userMessage, prior, spoken, voiceSession, customInstructions = '' }) => {
    const assistantId = assistantMessage.id;
    const persist = (text, extra = {}) => localChat.saveMessages(sessionId, [
      ...prior, userMessage, { ...assistantMessage, content: text, isLoading: false, ...extra },
    ]);
    let provider = standalone.getProvider();
    let model = standalone.getModel();
    const picked = parseCloudModel(selectedModel);
    if (picked && standalone.loadKeys()[picked.provider]) {
      ({ provider, model } = picked);
    }
    // No internet, but a model downloaded on this phone: answer with that
    // instead of failing - chat, Speak, AMARYA, MYRA and the Energy Core alike.
    if (isNativeApp() && provider !== 'phone' && typeof navigator !== 'undefined' && navigator.onLine === false) {
      const offlineModel = await standalone.pickDefaultModel('phone');
      if (offlineModel) { provider = 'phone'; model = offlineModel; }
    }
    const key = standalone.loadKeys()[provider];
    const startedAt = performance.now();

    const fail = (text) => {
      persist(text);
      setMessages((prev) => prev.map((m) =>
        m.id === assistantId ? { ...m, content: text, isLoading: false } : m));
      setStreaming(false);
      streamingRef.current = false;
      if (spoken) setVoiceAiResponse(text);
    };

    // Strict RAG gate on device: when "Answer from my files" is ON, never answer from general knowledge if no files are uploaded!
    let deviceRagDocs = null;
    if (!spoken && isRagEnabled) {
      let localDocs = uploadedFiles.filter((f) => !f.session_id || f.session_id === sessionId);
      if (!localDocs.length) {
        try {
          const stored = JSON.parse(localStorage.getItem(`sm_local_docs_${sessionId}`) || '[]');
          if (Array.isArray(stored)) localDocs = stored;
        } catch {}
      }
      if (!localDocs.length) {
        const strictMsg = 'Answer from my files (RAG) is ON, so answers come only from files you have uploaded — and this chat has no uploaded files yet. Tap + → Attach files to upload a document, or turn "Answer from my files" OFF to ask normally.';
        fail(strictMsg);
        return;
      }
      deviceRagDocs = localDocs;
    }

    const fact = !deviceRagDocs && localStorage.getItem('sm_memory_enabled') !== 'false'
      ? localChat.rememberRequest(prompt) : '';
    if (fact) {
      const saved = localChat.addFact(fact).some((row) => (row.content || row.fact) === fact);
      fail(saved ? 'Saved to memory on this device.' : 'Could not save to memory on this device.');
      return;
    }

    /* "Ek photo banao…" / "make a video of…": made here, from the phone, the
       way the PC makes them - no PC and no AI key needed (utils/phoneMedia.js). */
    if (!spoken && (isImageRequest(prompt) || isVideoRequest(prompt))) {
      const wantsVideo = isVideoRequest(prompt);
      const show = (content, done = false) => setMessages((prev) => prev.map((m) =>
        m.id === assistantId ? { ...m, content, isLoading: !done } : m));
      try {
        const description = mediaPrompt(prompt);
        if (wantsVideo) {
          const url = await makeVideo(description, { aspect: '9:16', seconds: 5, onNote: (t) => show(t) });
          show(`Here is your video - made with LTX-Video on Hugging Face (free).\n<video controls src="${url}"></video>`, true);
        } else {
          const urls = await makeImages(description, { count: 2, aspect: '1:1', onNote: (t) => show(t) });
          show(`Here ${urls.length === 1 ? 'is your picture' : `are ${urls.length} pictures`} - made with free AI (FLUX on Hugging Face, or AI Horde).\n\n${urls.map((u) => `![${description.slice(0, 80).replace(/[[\]]/g, '')}](${u})`).join('\n\n')}`, true);
        }
      } catch (err) {
        show(err.message || 'It could not be made just now - try again in a minute.', true);
      }
      setStreaming(false);
      streamingRef.current = false;
      return;
    }

    if (!provider || (!key && provider !== 'phone')) {
      fail('No AI provider key is configured yet. Open Settings → AI Provider and add a free Google Gemini, Groq, or OpenRouter key to start chatting.');
      return;
    }
    /* A key with no model was a dead end: the reply was an instruction to go
       and choose one. Anyone who has entered a key has said which provider
       they want, so choose from it here instead of handing the job back. */
    if (!model) {
      model = await standalone.pickDefaultModel(provider, key);
      if (!model && provider === 'phone') {
        fail('No model is downloaded on this phone yet. Open Settings → AI Provider → On this phone and download one (Gemma 4 E4B is the best all-rounder).');
        return;
      }
      if (!model) {
        fail('That key did not list any models, so there is nothing to run. '
          + 'Check it in Settings → AI Provider — a key that has been revoked '
          + 'or copied short fails exactly this way.');
        return;
      }
    }

    const controller = new AbortController();
    directAbortRef.current = controller;
    let sofar = '';
    let phoneStats = null;   // the engine's own measurements, for the stats card
    // A recorded voice message goes with this one turn only.
    let voiceClip = voiceClipRef.current;
    voiceClipRef.current = null;
    /* A voice message is first written down, then answered as typed words.
       Sent as bare audio with "Voice message (5.3 s)" as its text, the small
       on-phone model echoed the question or ignored it ("my name is Shashwat"
       answered as "my name is Smaran"), and the history kept only the label -
       so "explain what I asked earlier" had nothing to go on (owner, 2026-11-23). */
    // The clip belongs only to the voice message it was recorded for - a
    // leftover one rode along with the next typed question (2026-11-23).
    if (voiceClip && !String(prompt || '').startsWith('🎤 Voice message')) voiceClip = null;
    if (voiceClip) {
      setMessages((prev) => prev.map((m) => (m.id === assistantId ? { ...m, content: 'Listening to your voice message…', isLoading: true } : m)));
      const phoneModel = provider === 'phone' ? model : await standalone.pickDefaultModel('phone').catch(() => '');
      const heard = await standalone.transcribeClip(voiceClip, { signal: controller.signal, phoneModel });
      if (!heard) { fail('No words could be heard in that voice message, or this phone has nothing to transcribe it with. Download an on-phone model, or add a free Groq or Gemini key, in Settings → AI Provider - or use the microphone button to dictate.'); return; }
      prompt = heard;
      userMessage = { ...userMessage, content: `🎤 ${heard}` };
      setMessages((prev) => prev.map((m) => (m.id === userMessage.id ? { ...m, content: `🎤 ${heard}` } : m)));
      voiceClip = null;     // answered from the words now, with the whole conversation
    }
    // Who made SMARAN: from the verified facts, never the model's guess.
    if (asksAboutMaker(prompt)) {
      const text = makerAnswer();
      setMessages((prev) => prev.map((m) => (m.id === assistantId ? { ...m, content: text, isLoading: false } : m)));
      persist(text);
      setStreaming(false);
      streamingRef.current = false;
      if (spoken) { setVoiceAiResponse(text); speakText(text, selectedLanguage); }
      return;
    }
    // "My name is…", "I work at…": kept for every later chat on this phone.
    if (!deviceRagDocs && localStorage.getItem('sm_memory_enabled') !== 'false') localChat.rememberFactsSaid(prompt);
    let petMood = 'idle';
    window.dispatchEvent(new CustomEvent('smaran:pet-state', { detail: { state: 'running', message: 'Thinking…' } }));

    // A spoken question about the world is looked up first, quietly
    // (utils/voiceGrounding.js), so the call answers from facts, not memory.
    // Offline there is nothing to look up.
    /* A spoken answer is read out a sentence at a time as it is written
       (createSpeechStream), the first one as soon as it is finished. */
    let phoneVoice = null;
    let phoneSpokenUpto = 0;
    const speakAsWritten = () => {
      if (!spoken || !autoSpeakEnabled || !isVoiceModeOpenRef.current || voiceSession !== voiceSessionRef.current) return;
      const rest = sofar.slice(phoneSpokenUpto);
      const finished = /^[\s\S]*[.!?।](?=\s)/.exec(rest);
      if (!finished || finished[0].trim().length < (phoneSpokenUpto ? 40 : 12)) return;
      phoneVoice = phoneVoice || createSpeechStream(selectedLanguage);
      if (!phoneVoice) return;
      phoneVoice.push(finished[0]);
      phoneSpokenUpto += finished[0].length;
    };

    let groundedInstructions = customInstructions;
    if (spoken && needsWeb(prompt) && navigator.onLine !== false) {
      const facts = await phoneWebFacts(prompt, { signal: controller.signal });
      groundedInstructions = [customInstructions, voiceFactsRule(facts)].filter(Boolean).join('\n\n');
    }

    try {
      await standalone.streamReply({
        provider,
        model,
        key,
        messages: conversationFor(prompt, prior, sessionId, deviceRagDocs, groundedInstructions),
        signal: controller.signal,
        onStats: (stats) => { phoneStats = stats; },
        ...(voiceClip ? { audioBase64: voiceClip } : {}),
        onWait: (seconds) => setMessages((prev) => prev.map((m) =>
          m.id === assistantId ? { ...m, content: `The provider asked to wait - answering in ${seconds} s.`, isLoading: true } : m)),
        onToken: (chunk) => {
          sofar += chunk;
          // The companion talks while the words arrive, here as on the PC.
          window.dispatchEvent(new CustomEvent('smaran:pet-talk', { detail: { text: chunk } }));
          setMessages((prev) => prev.map((m) =>
            m.id === assistantId ? { ...m, content: sofar, isLoading: false } : m));
          speakAsWritten();
        },
      });
      petMood = moodFromReply(sofar);

      if (!sofar.trim()) {
        sofar = 'The model returned an empty reply. Try again, or pick a '
          + 'different model in Settings.';
        setMessages((prev) => prev.map((m) =>
          m.id === assistantId ? { ...m, content: sofar, isLoading: false } : m));
      }
      // What answered, and how long it took: said under the reply.
      const answeredBy = { onDevice: { provider, model, seconds: (performance.now() - startedAt) / 1000, ...(phoneStats ? { stats: phoneStats } : {}) } };
      setMessages((prev) => prev.map((m) => (m.id === assistantId ? { ...m, ...answeredBy } : m)));

      // Kept on the device, so the conversation is still here tomorrow.
      persist(sofar, answeredBy);

      /* Queued for the paired computer.
         queueForSync has existed with no callers at all, so the sync endpoint
         - which merges both ways and is perfectly real - was only ever handed
         an empty list. Nothing written on the phone had a way of reaching the
         desktop, which is why a conversation could not be picked up there. */
      const stamp = new Date().toISOString();
      queueForSync({
        session_id: sessionId,
        session_title: localChat.titleFrom(prompt),
        role: 'user',
        content: prompt,
        created_at: stamp,
      });
      queueForSync({
        session_id: sessionId,
        session_title: localChat.titleFrom(prompt),
        role: 'assistant',
        content: sofar,
        model_used: model,
        created_at: new Date().toISOString(),
      });

      if (spoken && isVoiceModeOpenRef.current && voiceSession === voiceSessionRef.current) {
        setVoiceAiResponse(sofar);
        if (phoneVoice) {
          // Most of it is already being said; hand over the rest.
          phoneVoice.push(sofar.slice(phoneSpokenUpto));
          phoneVoice.end();
        } else {
          speakText(sofar, selectedLanguage);
        }
      }
    } catch (error) {
      if (error?.name !== 'AbortError') {
        petMood = 'sad';
        fail(error?.message || 'That request could not be completed.');
        return;
      }
      setMessages((prev) => prev.map((m) =>
        m.id === assistantId
          ? { ...m, content: sofar || 'Stopped.', isLoading: false }
          : m));
      persist(sofar || 'Stopped.');
      if (spoken) setVoiceAiResponse(sofar || 'Stopped.');
    } finally {
      directAbortRef.current = null;
      setStreaming(false);
      streamingRef.current = false;
      // How the answer went, acted out (utils/petMood.js); idle when stopped.
      window.dispatchEvent(new CustomEvent('smaran:pet-state', {
        detail: { state: petMood, message: MOOD_MESSAGES[petMood] || '' } }));
      setTimeout(scrollToBottom, 60);
    }
  };

  // Repointed after every render so the send-prompt listener above,
  // which is registered once, always calls the current implementation.
  useEffect(() => { handleSendRef.current = handleSend; });

  /* Code mode with a folder open: run the coding agent and show its steps.
   * The model is whatever is selected - a local Ollama model, or a cloud one
   * (the backend uses the key saved on this machine; one kept only in this
   * browser is passed along). */
  const runCodeAgent = async ({ userPrompt, assistantId, sessionId, sendId, instructions = '', readOnly = false, autonomy = '' }) => {
    const started = performance.now();
    const cloud = getCloudRoutingPayload();
    const local = selectedModel && !selectedModel.startsWith('cloud:') && selectedModel !== 'auto' ? selectedModel : '';
    const history = messages
      .filter((m) => (m.role === 'user' || m.role === 'assistant') && m.content && !m.isLoading)
      .slice(-8)
      .map((m) => ({ role: m.role, content: String(m.content).slice(0, 4000) }));
    const update = (fn) => setMessages((prev) => prev.map((m) => (m.id === assistantId ? fn(m) : m)));
    update((m) => ({ ...m, agentSteps: [], agentRunId: null, agentTodos: [], content: '' }));

    let said = '';
    let failure = '';
    let steps = [];
    let todos = [];
    let runId = null;
    let checkpointId = null;
    let answeredBy = '';
    // Speed, first token and tokens for the run, as the backend measured them.
    let runStats = null;
    let rafId = 0;

    const flushUI = () => {
      if (rafId) {
        window.cancelAnimationFrame(rafId);
        rafId = 0;
      }
      const snapSteps = steps;
      const snapTodos = todos;
      const snapSaid = said;
      const snapRunId = runId;
      const snapCp = checkpointId;
      update((m) => ({
        ...m,
        agentSteps: snapSteps,
        agentTodos: snapTodos,
        agentRunId: snapRunId ?? m.agentRunId,
        agentCheckpoint: snapCp ?? m.agentCheckpoint,
        content: snapSaid,
      }));
    };

    const scheduleUI = () => {
      if (rafId) return;
      rafId = window.requestAnimationFrame(() => {
        rafId = 0;
        flushUI();
      });
    };

    const agentController = new AbortController();
    chatAbortRef.current = agentController;
    try {
      const res = await fetch(`${API_BASE}/api/agent/run`, {
        method: 'POST',
        credentials: 'include',
        signal: agentController.signal,
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({
          task: userPrompt,
          model: cloud.cloud_model || local,
          provider: cloud.cloud_provider || '',
          api_key: cloud.cloud_api_key || '',
          root: workspaceStatus?.root || '',
          history,
          session_id: sessionId || undefined,
          autonomy_level: autonomy || codeAutonomy,
          // The picked agent's instructions (@agent or the chosen custom
          // agent) and /plan's look-only run: both were dropped here, so in
          // Code mode an @agent was only a name.
          instructions: instructions || undefined,
          read_only: readOnly || undefined,
          // No mode sent: the backend follows the Approval button as it is at
          // each step, so switching it during a run takes effect.
        }),
      });
      if (!res.ok || !res.body) throw new Error(`SMARAN Code could not start (HTTP ${res.status}).`);
      const reader = res.body.getReader();
      const decoder = new TextDecoder('utf-8');
      let buffer = '';
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split('\n');
        buffer = lines.pop() || '';
        let dirty = false;
        let urgent = false;
        for (const line of lines) {
          if (!line.trim()) continue;
          let event;
          try { event = JSON.parse(line); } catch { continue; }
          if (event.type === 'run') {
            runId = event.id;
            urgent = true;
          } else if (event.type === 'checkpoint') {
            checkpointId = event.run_id;
            dirty = true;
          } else if (event.type === 'todo' && Array.isArray(event.todos)) {
            todos = event.todos;
            dirty = true;
          } else if (event.type === 'steered' && Array.isArray(event.notes)) {
            said = `${said ? `${said}\n\n` : ''}> **Steered live:** ${event.notes.join(' · ')}`;
            dirty = true;
          } else if (event.type === 'message') {
            said = said ? `${said}\n\n${event.text}` : event.text;
            emitPetTalk(event.text);
            dirty = true;
          } else if (event.type === 'error') {
            failure = event.message;
            emitPetState('failed', 'Something went wrong');
            urgent = true;
          } else if (event.type === 'done') {
            if (event.model) answeredBy = event.model;
            runStats = pickRunStats(event);
          } else if (['tool_call', 'approval_needed', 'approval', 'tool_result', 'plan', 'replan', 'security_review'].includes(event.type)) {
            if (event.type === 'approval_needed') {
              haptic('attention');
              emitPetState('curious', 'Needs your approval');
              urgent = true;
            } else {
              emitPetState('running', 'Working on code…');
              dirty = true;
            }
            if (String(event.name || '').startsWith('browser_')) {
              setIsCodeBrowserOpen(true);
              window.dispatchEvent(new CustomEvent('smaran:code-browser-refresh'));
            }
            steps = applyAgentEvent(steps, event);
          }
        }
        if (urgent) flushUI();
        else if (dirty) scheduleUI();
      }
      flushUI();
    } catch (err) {
      flushUI();
      if (err?.name !== 'AbortError') {
        failure = err.message || String(err);
      } else {
        said = said || 'Stopped.';
      }
    } finally {
      if (chatAbortRef.current === agentController) chatAbortRef.current = null;
    }

    const changed = steps.filter((s) => s.status === 'done' && ['write_file', 'edit_file', 'multi_edit', 'scaffold_project'].includes(s.name))
      .map((s) => s.arguments?.path || s.arguments?.name).filter(Boolean);
    let content = said || (failure ? '' : 'Done.');
    if (failure) content = `${content ? `${content}\n\n` : ''}**Stopped:** ${failure}`;
    if (changed.length) content += `\n\n**Files changed:** ${[...new Set(changed)].map((p) => `\`${p}\``).join(', ')}`;
    const elapsed = Math.round(performance.now() - started);
    update((m) => ({ ...m, content, agentSteps: steps, agentTodos: todos, isLoading: false, response_time_ms: elapsed,
      ...runStats,
      ...(answeredBy ? { backendModel: answeredBy, modelUsed: answeredBy, measurementSource: 'reported by the agent run' } : {}) }));
    releaseSend(sendId);
    haptic(failure ? 'error' : 'success');
    if (failure) emitPetState('sad', 'Hit a snag');
    else emitPetReply(content);

    // The backend keeps the finished run in the conversation (it runs as a
    // job, so it is saved even if this screen is closed before it ends).
  };

  /* Open an app inside the conversation and keep it there: the card is a
     message of its own, saved with the chat, so it is back after a reload
     with whatever was in it (the app's data lives on the computer). */
  const openChatApp = async (appId) => {
    if (noBackend()) {
      if (appId === 'notes' || appId === 'tasks') {
        onNavigate?.('pages');
        return;
      }
      window.dispatchEvent(new CustomEvent('smaran:dictation-error', {
        detail: { message: 'Scheduled tasks run on your computer - link this phone to it first (Settings -> Connectors & Devices).' },
      }));
      return;
    }
    let sessionId = activeSessionId;
    if (!sessionId) sessionId = (await onEnsureSession?.())?.id;
    const marker = appMarker(appId);
    const now = Date.now();
    setMessages((prev) => [...prev,
      { id: `app-user-${now}`, role: 'user', content: `/${appId}` },
      { id: `app-${now}`, role: 'assistant', content: marker }]);
    if (sessionId) {
      fetchWithAuth(`${API_BASE}/api/chat/sessions/${sessionId}/messages`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ messages: [{ role: 'user', content: `/${appId}` }, { role: 'assistant', content: marker }] }),
      }).catch(() => {});
    }
    setPlusMenuOpen(false);
    setTimeout(scrollToBottom, 80);
  };

  /**
   * Execute non-conversational / slash actions directly (UI navigation, memory
   * saving via /learn, conversation compaction via /compact, compare, enhance).
   * Returns `true` if handled completely; returns a workflow descriptor object
   * if execution should continue to the AI with rewritten instructions.
   */
  const executeSlashAction = async (parsedCmd, currentInput = '') => {
    const { action, args } = parsedCmd;
    if (!action) return false;

    if (action.mode === 'app') {
      setInput('');
      await openChatApp(action.target);
      return true;
    }

    if (action.mode === 'navigate') {
      setInput('');
      setPaletteState(null);
      if (action.target === 'browser' && args) {
        try { sessionStorage.setItem('sm_browser_goal', args); } catch {}
        window.dispatchEvent(new CustomEvent('smaran:browser-goal', { detail: args }));
      }
      if ((action.target === 'images' || action.target === 'videos') && args) {
        try { localStorage.setItem('sm_studio_prompt', args); } catch {}
      }
      onNavigate?.(action.target);
      return true;
    }

    if (action.mode === 'new') {
      setInput('');
      setAttachedMentions([]);
      setPaletteState(null);
      await onEnsureSession?.();
      composerRef.current?.focus?.();
      return true;
    }

    if (action.mode === 'compare') {
      const promptForCompare = args || String(currentInput || '').replace(/^\/compare\s*/i, '').trim();
      setInput('');
      setComparePrompt(promptForCompare);
      setIsModelCompareOpen(true);
      return true;
    }

    if (action.mode === 'enhance') {
      const targetText = args || String(currentInput || '').replace(/^\/enhance\s*/i, '').trim();
      if (!targetText) {
        showDeviceNotice('Write a prompt or `/enhance <text>` to rewrite and sharpen it.');
        return true;
      }
      if (!enhancing) {
        setEnhancing(true);
        try {
          const data = await polishPrompt(targetText, 'enhance');
          if (data?.text) setInput(data.text);
          if (!data?.changed) notify('Your prompt is already clear.');
        } catch (err) {
          notify(err?.message || 'Could not enhance the prompt.');
        } finally {
          setEnhancing(false);
        }
      }
      return true;
    }

    if (action.mode === 'compact') {
      const summary = buildCompactSummary(messagesRef.current);
      if (!summary) {
        setInput('');
        showDeviceNotice('Nothing to compact yet — start a conversation first.');
        return true;
      }
      const compactedMsg = {
        id: `compact-${Date.now()}`,
        role: 'assistant',
        content: summary,
        isAction: true,
        created_at: new Date().toISOString(),
      };
      setInput('');
      setMessages([compactedMsg]);
      if (activeSessionId) {
        if (noBackend()) {
          localChat.saveMessages(activeSessionId, [compactedMsg]);
        } else {
          fetchWithAuth(`${API_BASE}/api/chat/sessions/${activeSessionId}/messages`, { method: 'DELETE' })
            .then(() => fetchWithAuth(`${API_BASE}/api/chat/sessions/${activeSessionId}/messages`, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ messages: [{ role: 'assistant', content: summary }] }),
            }))
            .catch(() => {});
        }
      }
      showDeviceNotice('Conversation compacted to free context space.');
      return true;
    }

    if (action.mode === 'learn') {
      if (!args) {
        setInput('/learn ');
        showDeviceNotice('Type the rule or preference to save after `/learn ` and press Send.');
        composerRef.current?.focus?.();
        return true;
      }
      localChat.addFact(args);
      if (!noBackend()) {
        try {
          const res = await fetchWithAuth(`${API_BASE}/api/memory`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ fact: args, category: 'durable_record' }),
          });
          if (!res.ok) throw new Error(`HTTP ${res.status}`);
        } catch (err) {
          showDeviceNotice(`Saved locally; server memory sync note: ${err?.message || 'offline'}`);
        }
      }
      const now = Date.now();
      const userEntry = { id: `learn-u-${now}`, role: 'user', content: `/learn ${args}`, created_at: new Date().toISOString() };
      const botEntry = {
        id: `learn-a-${now + 1}`,
        role: 'assistant',
        content: `Saved to SMARAN Memory:\n> **${args}**\n\nI will remember and apply this rule across future tasks.`,
        isAction: true,
        created_at: new Date().toISOString(),
      };
      setInput('');
      setMessages((prev) => [...prev, userEntry, botEntry]);
      if (activeSessionId) {
        if (noBackend()) {
          localChat.saveMessages(activeSessionId, [...messagesRef.current, userEntry, botEntry]);
        } else {
          fetchWithAuth(`${API_BASE}/api/chat/sessions/${activeSessionId}/messages`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ messages: [{ role: 'user', content: userEntry.content }, { role: 'assistant', content: botEntry.content }] }),
          }).catch(() => {});
        }
      }
      window.dispatchEvent(new CustomEvent('smaran:pet-state', { detail: { state: 'happy', message: 'Remembered!' } }));
      setTimeout(scrollToBottom, 60);
      return true;
    }

    if (action.mode === 'workflow') {
      if (action.id === 'research') enableWebSearch(true);
      if (!args) {
        setInput(`${action.command} `);
        showDeviceNotice(
          action.id === 'research'
            ? 'Live Web Search is ON — type your topic after /research and press Send.'
            : `Type your request after ${action.command} and press Send.`,
        );
        composerRef.current?.focus?.();
        return true;
      }
      return {
        workflowAction: action.id,
        displayPrompt: `${action.command} ${args}`,
        executionPrompt: buildWorkflowPrompt(action.id, args),
        forceTeam: action.id === 'teamwork' || action.id === 'swarm',
      };
    }

    return false;
  };

  const handlePaletteSelect = useCallback((item) => {
    if (!item || !paletteState) return;
    const el = composerRef.current;
    const currentText = el?.value ?? inputValueRef.current ?? '';
    const caret = typeof el?.selectionStart === 'number' ? el.selectionStart : currentText.length;
    const liveTrigger = detectComposerTrigger(currentText, caret) || paletteState.trigger;

    if (paletteState.mode === 'mention') {
      const token = formatMentionToken(item);
      const applied = applyTriggerSelection(currentText, liveTrigger, `${token} `);
      setAttachedMentions((prev) => (
        prev.some((m) => m.kind === item.kind && m.id === item.id) ? prev : [...prev, item]
      ));
      inputValueRef.current = applied.text;
      setInput(applied.text);
      setPaletteState(null);
      window.requestAnimationFrame(() => {
        if (el) {
          el.focus();
          try { el.setSelectionRange(applied.cursor, applied.cursor); } catch {}
          autoSizeComposer(el);
        }
      });
      return;
    }

    // Action selection — always replace an active `/action` token cleanly without duplicating it.
    setPaletteState(null);
    if (!item.takesArgs) {
      executeSlashAction({ action: item, args: '' }, currentText);
      return;
    }
    if ((item.mode === 'compare' || item.mode === 'enhance') && !liveTrigger && currentText.trim()) {
      executeSlashAction({ action: item, args: currentText.trim() }, currentText);
      return;
    }
    let applied;
    if (liveTrigger && liveTrigger.mode === 'action') {
      applied = applyTriggerSelection(currentText, liveTrigger, `${item.command} `);
    } else {
      const stripped = currentText.replace(/^\s*\/\S*\s*/, '').trimStart();
      const nextText = stripped ? `${item.command} ${stripped}` : `${item.command} `;
      applied = { text: nextText, cursor: item.command.length + 1 };
    }
    inputValueRef.current = applied.text;
    setInput(applied.text);
    window.requestAnimationFrame(() => {
      if (el) {
        el.focus();
        const pos = applied.cursor;
        try { el.setSelectionRange(pos, pos); } catch {}
        autoSizeComposer(el);
      }
    });
  }, [paletteState]);

  const handleSend = async (e, directPrompt = null, isVoicePrompt = false) => {
    const voiceSession = voiceSessionRef.current;
    if (e && e.preventDefault) e.preventDefault();
    let userPrompt = (directPrompt || input || '').trim();
    /* A spoken turn must never end in silence.
     *
     * Everything that fills the voice bubble and speaks the reply lives
     * in this function's finally block, so returning here skipped all of
     * it: no answer, no error, no sound. Somebody who spoke while the
     * previous answer was still streaming got nothing back at all and no
     * way to tell whether the app had heard them.
     *
     * Typing has the composer to show it was not sent. Speaking has
     * nothing, so it is said out loud. */
    if (!userPrompt || streaming || streamingRef.current) {
      if (userPrompt && (streaming || streamingRef.current) && (isVoicePrompt || isVoiceModeOpenRef.current)) {
        emitVoiceReply(selectedLanguage === 'hi'
          ? (assistantGender() === 'female' ? 'मैं अभी पिछला जवाब दे रही हूँ। एक पल रुकिए और फिर कहिए।' : 'मैं अभी पिछला जवाब दे रहा हूँ। एक पल रुकिए और फिर कहिए।')
          : 'I am still answering the last one. Give me a moment, then say it again.');
      } else if (userPrompt) {
        // Typed: the words stay in the box, and now it says why they were
        // not sent - pressing Send used to do nothing visible at all.
        window.dispatchEvent(new CustomEvent('smaran:dictation-error', {
          detail: { message: 'Still answering the last message - send this once it has finished.' },
        }));
      }
      return;
    }
    setPaletteState(null);
    // Auto-correct (Prompt Enhancer): typed messages only, never voice, and
    // never slower than a few seconds - on any failure the original is sent.
    if (autoCorrect && !directPrompt && !isVoicePrompt && userPrompt.length >= 3 && userPrompt.length <= 4000
        && !userPrompt.startsWith('/') && !/```/.test(userPrompt)) {
      try {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 9000);
        const data = await polishPrompt(userPrompt, 'correct', controller.signal);
        clearTimeout(timer);
        if (data?.text && data.changed) userPrompt = data.text.trim();
      } catch { /* send what was typed */ }
    }
    // Execute Antigravity-style slash / Actions (without recording utility commands as LLM turns)
    const slashParsed = !isVoicePrompt ? parseSlashCommand(userPrompt) : null;
    let workflowOutcome = null;
    if (slashParsed) {
      const outcome = await executeSlashAction(slashParsed, userPrompt);
      if (outcome === true) return;
      if (outcome && typeof outcome === 'object') {
        workflowOutcome = outcome;
      }
    }
    const pendingMentions = attachedMentions.slice();
    const hasMentions = pendingMentions.length > 0 || /@\[[a-z]+:[^\]\r\n]+\]/.test(userPrompt);
    const deviceOutcome = workflowOutcome || hasMentions ? null : await handleIfDeviceCommand(userPrompt);
    if (isVoicePrompt && voiceSession !== voiceSessionRef.current) return;
    if (deviceOutcome) {
      setInput('');
      // If this is going to float, float something worth looking at.
      //
      // The app shrinks into a picture-in-picture window after it opens
      // something, and that window shows whatever screen was in front. Asked
      // from the chat, that is the chat - so the float came up showing torn
      // fragments of a conversation and no character at all, which is what was
      // reported. Opening the call first puts the character in the window, and
      // keeps the microphone live inside it, which is the other half of what
      // was asked for.
      // Not when something just started playing: a call greets and listens,
      // both take audio focus, and the song paused itself before it began.
      //
      // No longer done: PipCompanion draws the character in the floating
      // window from any screen, so a call no longer has to be opened - with
      // its greeting and its microphone - just to have something to show.
      // Said aloud, and shown. emitVoiceReply fills the call bubble, which is
      // not on screen when the command was typed - so without the second line
      // a typed command would answer with nothing visible at all.
      // Same reason as the call path: nothing may speak over, or listen over,
      // something that has just started playing.
      if (deviceOutcome.startsPlayback) {
        if (isVoiceModeOpenRef.current) closeVoiceMode();
      } else {
        emitVoiceReply(deviceOutcome.spoken);
      }
      window.dispatchEvent(new CustomEvent('smaran:pet-state', {
        detail: { state: 'waving', message: deviceOutcome.spoken },
      }));
      if (!isVoicePrompt) showDeviceNotice(deviceOutcome.spoken);
      return;
    }

    window.dispatchEvent(new CustomEvent('smaran:pet-state', { detail: { state: 'running', message: 'Working on it…' } }));

    // Spoken turns are answered conversationally, without web/document grounding.
    const isVoiceTurn = Boolean(isVoicePrompt || isVoiceModeOpenRef.current);

    // setActiveSessionId was called here and was never defined - not a prop,
    // not local state - so this line threw a ReferenceError and killed the
    // send. It also invented a session id the server had never heard of.
    // Ask the parent for a real one instead, and only fall back to a local id
    // if that fails too.
    /* Claim the conversation before anything can yield.
       `await onEnsureSession()` below hands control back to React: the parent
       stores the new session id, this component re-renders with it, and the
       effect keyed on `activeSessionId` runs - all before the assignment that
       used to sit further down. Setting the flag there left a window where a
       history fetch could start, come back empty, and erase the message being
       sent. `setStreaming` stays where it was; it drives the UI, and only this
       ref is read by the guards. */
    streamingRef.current = true;
    const mySend = ++sendIdRef.current;
    streamSessionRef.current = activeSessionId || 'pending';

    let targetSessionId = activeSessionId;
    if (!targetSessionId) {
      const created = await onEnsureSession?.();
      targetSessionId = created?.id
        || ('session_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 6));
    }
    if (sendIdRef.current === mySend) streamSessionRef.current = targetSessionId;

    if (translateTimerRef.current) {
      clearTimeout(translateTimerRef.current);
    }
    setIsTranslating(false);

    setInput('');
    setAttachedMentions([]);
    // Collapse the composer back to a single row once the message is sent.
    if (composerRef.current) composerRef.current.style.height = 'auto';
    setStreaming(true);
    streamingRef.current = true;
    incomingQueueRef.current = [];

    // Resolve any attached or typed @ Mentions into real workspace/doc/agent/plugin context.
    const rawForMentions = workflowOutcome ? (slashParsed?.args || userPrompt) : userPrompt;
    const resolvedMentions = hasMentions
      ? await resolveMentionsForSend({
          prompt: rawForMentions,
          attachedMentions: pendingMentions,
          knownCandidates: mentionCandidates,
          apiBase: API_BASE,
          fetchWithAuth,
          pagesApi,
          noBackend: noBackend(),
        })
      : { augmentedPrompt: rawForMentions, displayPrompt: rawForMentions, agentSystemPrompt: '', useTeamDirector: false, resolvedCount: 0 };

    const displayPrompt = workflowOutcome
      ? `/${workflowOutcome.workflowAction} ${resolvedMentions.displayPrompt}`.trim()
      : (resolvedMentions.displayPrompt || userPrompt);
    const executionPrompt = workflowOutcome
      ? buildWorkflowPrompt(workflowOutcome.workflowAction, resolvedMentions.augmentedPrompt)
      : (resolvedMentions.augmentedPrompt || userPrompt);
    const effectiveCustomInstructions = [
      activeCustomAgent?.system_prompt,
      resolvedMentions.agentSystemPrompt,
    ].filter(Boolean).join('\n\n') || undefined;

    const userMessage = {
      id: Date.now(),
      role: 'user',
      content: displayPrompt,
      created_at: new Date().toISOString(),
    };

    const assistantMessage = {
      id: Date.now() + 1,
      role: 'assistant',
      content: '',
      references: [],
      created_at: new Date().toISOString(),
      isLoading: true,
    };

    const deviceHistory = noBackend() || loadedHistorySession.current !== targetSessionId
      ? localChat.loadMessages(targetSessionId)
      : messagesRef.current.slice();
    setMessages((prev) => [...prev, userMessage, assistantMessage]);
    setTimeout(scrollToBottom, 50);
    // The first message names the conversation; the sidebar hears it here
    // rather than waiting for the next reload (the server saves the same name).
    window.dispatchEvent(new CustomEvent('smaran:session-named', {
      detail: { id: targetSessionId, title: String(displayPrompt || '').trim().slice(0, 30) },
    }));
    haptic('send');

    /* No backend: answer from the device itself.
     *
     * A phone with no computer linked has nothing behind /api, so every path
     * below this would have failed. It talks to the chosen provider directly
     * instead - the key is on the device and goes to that provider and
     * nowhere else. Documents, local models and desktop control genuinely do
     * need a computer and are not pretended at; plain conversation does not,
     * and now works. */
    let onDevice = noBackend();
    /* A link that does not answer is the same as no link, for this question.
       Checked here rather than trusted, with the same brief probe pairing
       uses, so a computer that is off or on another network costs three
       seconds instead of the whole request. */
    if (!onDevice && isNativeApp() && loadLink()?.url) {
      // Once it has been found missing, do not spend three seconds finding it
      // missing again on every message.
      // A recent "missing" is trusted for 15 s, then asked again.
      const recent = Date.now() - hostProbedAt.current < 15000;
      const alive = hostAlive === false && recent ? false : await probeHost(loadLink().url);
      hostProbedAt.current = Date.now();
      setHostAlive(alive);
      if (!alive) {
        onDevice = true;
        // Its address may simply have changed: look for it (at most every two
        // minutes) and, when it proves who it is, reconnect after this reply.
        // With Wi-Fi off the notice still said "looking for it on this Wi-Fi"
        // (seen on the owner's phone, on mobile data). Say what is true:
        // on mobile data the computer at home cannot be reached at all, and
        // searching for it is pointless; when the phone does not say which
        // network it is on, say "the network".
        const via = (navigator.connection && navigator.connection.type) || '';
        const onMobileData = via === 'cellular';
        const searched = Date.now() - rediscoveredAt.current < 120000;
        if (!searched && !onMobileData) {
          rediscoveredAt.current = Date.now();
          rediscoverHost().then((found) => {
            if (!found) return;
            window.dispatchEvent(new CustomEvent('smaran:dictation-error', {
              detail: { message: 'Found your computer at its new address - reconnecting.' },
            }));
            setTimeout(() => window.location.reload(), 2500);
          });
        }
        window.dispatchEvent(new CustomEvent('smaran:dictation-error', {
          detail: {
            message: onMobileData
              ? 'This phone is on mobile data, so it cannot reach the computer it is linked to '
                + '(that needs the same Wi-Fi). This was answered on the phone. Documents and '
                + 'local models need that computer; ordinary questions do not.'
              : 'The computer this phone is linked to is not answering, so this was answered '
                + 'on the phone. Looking for it on '
                + (via === 'wifi' ? 'this Wi-Fi' : 'the network')
                + ' in case its address changed. Documents and local models need that '
                + 'computer; ordinary questions do not.',
          },
        }));
      }
    }

    // Something to do on the computer, and the computer is not answering:
    // said as it is. Left to the phone's model it answered "Calculator khul
    // gaya hai" once, and how-to steps the next time (2026-10-11).
    if (onDevice && loadLink()?.url && /\b(pc|computer|laptop|desktop)\b/i.test(executionPrompt)
        && /\b(kholo|khol|band|chalao|chala|bajao|dhoond|dhund|likho|bhejo|hatao|mitao|badlo|karo|kar do|open|close|start|launch|play|pause|stop|search|find|type|write|send|delete|install|turn|switch|restart|shut ?down|lock|screenshot)\b/i.test(executionPrompt)) {
      const reply = 'Your computer is not answering right now, so nothing was done on it. Check that SMARAN is open there, then try again.';
      setMessages((prev) => prev.map((msg) => (msg.id === assistantMessage.id
        ? { ...msg, content: reply, isLoading: false, isAction: true } : msg)));
      if (isVoiceTurn) emitVoiceReply(reply);
      releaseSend(mySend);
      return;
    }

    if (onDevice) {
      await answerOnDevice({
        prompt: executionPrompt,
        sessionId: targetSessionId,
        assistantMessage,
        userMessage,
        prior: deviceHistory,
        spoken: isVoiceTurn,
        voiceSession,
        customInstructions: effectiveCustomInstructions || '',
      });
      return;
    }

    /* SMARAN Code: the coding agent, not a chat reply.
     *
     * Code mode used to send the prompt to /api/chat with a different system
     * prompt, so it answered exactly like Chat - code in a message, nothing
     * read, nothing changed, nothing run. It now runs the agent loop
     * (/api/agent/run): it reads the files, edits them, runs the tests and
     * reads the output, step by step, each step shown as it happens. With
     * "Ask for approval" on, every change waits for Allow. With no folder open
     * it works in ~/SMARAN/Code (backend agent/tools.py) - requiring an open
     * folder here sent every such task to chat, which answered "save this
     * code to fizz.py and run it yourself". */
    // Team: the orchestrator plans, the best models build, it reviews.
    // What the picked action or mention changes about the run itself - in
    // any section, not only Code: @Team Director, /teamwork and /swarm run
    // the Team; /plan, /goal and an @plugin or @MCP server need the agent,
    // which has the tools to do them (chat only had their names).
    const runOpts = workflowOutcome ? workflowRunOptions(workflowOutcome.workflowAction) : {};
    const wantsTeam = (activeSection === 'code' && codeTeam) || resolvedMentions.useTeamDirector || runOpts.team;
    if (wantsTeam && !isVoiceTurn && !noBackend()) {
      window.dispatchEvent(new CustomEvent('smaran:director-run', { detail: { request: executionPrompt } }));
      setInput('');
      releaseSend(mySend);
      return;
    }
    const wantsAgent = activeSection === 'code' || runOpts.agent || (resolvedMentions.toolSources || []).length > 0;
    if (wantsAgent && !isVoiceTurn && !noBackend()) {
      await runCodeAgent({
        userPrompt: executionPrompt, assistantId: assistantMessage.id, sessionId: targetSessionId, sendId: mySend,
        instructions: effectiveCustomInstructions || '', readOnly: Boolean(runOpts.readOnly), autonomy: runOpts.autonomy || '',
      });
      return;
    }

    // Something to do - on the computer, or one of SMARAN's own controls - is
    // done here, not explained (doIfAsked). A spoken turn was checked before
    // it got here. This replaced a list of patterns that misfired: "mere
    // resume ki file dhoondo" pressed the media play/pause key.
    // Typed text is always checked - also while the call panel is open, which
    // made isVoiceTurn true and sent "notepad kholo..." to the chat model.
    if (!isVoicePrompt && !workflowOutcome && !hasMentions && await doIfAsked(userPrompt, { assistantId: assistantMessage.id })) {
      releaseSend(mySend);
      window.dispatchEvent(new CustomEvent('smaran:pet-state', { detail: { state: 'waving', message: 'Done!' } }));
      return;
    }

    let fullResponseText = '';
    // Voice turns speak each sentence as it is written (createSpeechStream).
    let voiceStream = null;
    let spokenUpto = 0;
    const streamVoice = () => {
      if (!isVoiceTurn || !autoSpeakEnabled || !audioEnabled || !isVoiceModeOpenRef.current
          || voiceSession !== voiceSessionRef.current) return;
      const rest = fullResponseText.slice(spokenUpto);
      // Up to the last finished sentence; the first one may be short so the
      // voice starts at once, later ones wait for a fuller piece.
      const done = /^[\s\S]*[.!?।](?=\s)/.exec(rest);
      if (!done || done[0].trim().length < (spokenUpto ? 60 : 12)) return;
      voiceStream = voiceStream || createSpeechStream(selectedLanguage);
      if (!voiceStream) return;
      voiceStream.push(done[0]);
      spokenUpto += done[0].length;
    };
    let displayedResponse = '';
    const chatController = new AbortController();
    chatAbortRef.current = chatController;
    try {
      const res = await fetch(`${API_BASE}/api/chat`, {
        method: 'POST',
        signal: chatController.signal,
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          session_id: targetSessionId,
          prompt: executionPrompt,
          // A spoken turn is a conversation, not a research request. Forcing web
          // or document grounding onto it makes the assistant read out search
          // results ("Based on retrieved context: ...") instead of answering,
          // so visible research stays off. A factual question is still looked
          // up, quietly, with voice_web (utils/voiceGrounding.js).
          collections: isVoiceTurn || !isRagEnabled ? [] : activeCollections,
          model: selectedModel,
          turbo: turboMode,
          // /research turns web search on for this very message: the state
          // it sets is not seen until the next render, so the first research
          // question used to go out without it.
          web_search: isVoiceTurn ? false : (isWebSearchEnabled || Boolean(workflowOutcome && workflowRunOptions(workflowOutcome.workflowAction).webSearch)),
          voice_web: isVoiceTurn && needsWeb(executionPrompt),
          // Whether RAG is on is what the toggle says, and nothing else.
          //
          // This used to also require `activeCollections.length > 0`, so with
          // RAG switched on and no collection picked in the sidebar the request
          // went out as rag_enabled:false - and the backend, told grounding was
          // off, answered from general knowledge while the button still read
          // RAG ON. There was no way to tell from the screen that the uploaded
          // files had not been consulted.
          //
          // An empty `collections` is not "no grounding", it is "no filter":
          // the backend already falls back to every document in the session.
          rag_enabled: !isVoiceTurn && isRagEnabled,
          assistant_gender: assistantGender(),
          // Spoken turns get short, proactive replies written to be heard.
          voice_mode: isVoiceTurn,
          voice_persona: isVoiceTurn ? localStorage.getItem('sm_voice_persona') : undefined,
          target_language: selectedLanguage,
          memory_enabled: localStorage.getItem('sm_memory_enabled') !== 'false',
          section: activeSection,
          workspace_root: workspaceStatus?.root || undefined,
          ask_for_approval: askForApproval,
          custom_instructions: effectiveCustomInstructions,
          ...getCloudRoutingPayload(),
        }),
      });

      if (!res.ok) {
        const errorBody = await parseJsonResponse(res);
        const failure = new Error(errorBody?.detail || `Server returned an error (${res.status})`);
        // A content-policy refusal is an answer, not a breakdown.
        failure.refusal = errorBody?.refusal === true;
        throw failure;
      }

      const reader = res.body.getReader();
      const decoder = new TextDecoder('utf-8');
      let references = [];

      let streamBuffer = '';
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;

        streamBuffer += decoder.decode(value, { stream: true });
        const lines = streamBuffer.split('\n');
        streamBuffer = lines.pop() || '';

        for (const line of lines) {
          if (line.trim()) {
            try {
              const parsed = JSON.parse(line);
              if (parsed.references) {
                references = parsed.references;
                setMessages((prev) =>
                  prev.map((msg) =>
                    msg.id === assistantMessage.id ? { ...msg, references } : msg
                  )
                );
              }
              if (isResearchEvent(parsed)) {
                setMessages((prev) => prev.map((msg) => (msg.id === assistantMessage.id ? applyResearchEvent(msg, parsed) : msg)));
                continue;
              }
              if (parsed.execution_source) setLastSource(String(parsed.execution_source).trim());
              if (parsed.model_routed) {
                setLastUsedModel(parsed.model_routed);
                setMessages((prev) =>
                  prev.map((msg) =>
                    msg.id === assistantMessage.id ? { ...msg, modelUsed: parsed.model_routed } : msg
                  )
                );
              }
              const backendMeasurements = extractBackendMeasurements(parsed);
              if (backendMeasurements.hasPayload) {
                setMessages((prev) =>
                  prev.map((msg) =>
                    msg.id === assistantMessage.id
                      ? { ...msg, ...backendMeasurements.messagePatch }
                      : msg
                  )
                );
              }
              if (backendMeasurements.telemetryPatch && Object.keys(backendMeasurements.telemetryPatch).length > 1) {
                setTelemetry((previous) => ({ ...previous, ...backendMeasurements.telemetryPatch }));
                window.dispatchEvent(new CustomEvent('smaran-inference-update', { detail: backendMeasurements.telemetryPatch }));
              }
              if (parsed.translated_response && selectedLanguage !== 'en') {
                fullResponseText = parsed.translated_response;
                displayedResponse = parsed.translated_response;
                setMessages((prev) =>
                  prev.map((msg) =>
                    msg.id === assistantMessage.id
                      ? { ...msg, content: parsed.translated_response, originalContent: parsed.original_response || fullResponseText }
                      : msg
                  )
                );
                if (typewriterTimerRef.current) {
                  clearInterval(typewriterTimerRef.current);
                  typewriterTimerRef.current = null;
                }
              }
              if (parsed.token) {
                if (!fullResponseText) window.dispatchEvent(new CustomEvent('smaran:pet-state', { detail: { state: 'review', message: 'Answering…' } }));
                fullResponseText += parsed.token;
                streamVoice();
                incomingQueueRef.current.push(parsed.token);
                if (!typewriterTimerRef.current) {
                  typewriterTimerRef.current = setInterval(() => {
                    if (incomingQueueRef.current.length > 0) {
                      const next = incomingQueueRef.current.shift();
                      displayedResponse += next;
                      // The companion's mouth shapes the words as they appear.
                      window.dispatchEvent(new CustomEvent('smaran:pet-talk', { detail: { text: next } }));
                      setMessages((prev) =>
                        prev.map((msg) =>
                          msg.id === assistantMessage.id
                            ? { ...msg, content: displayedResponse, isLoading: false, writing: true }
                            : msg
                        )
                      );
                      scrollToBottom();
                    } else if (!streamingRef.current) {
                      clearInterval(typewriterTimerRef.current);
                      typewriterTimerRef.current = null;
                    }
                  }, 12);
                }
              }
              if (parsed.error) {
                const visibleError = `Request failed: ${parsed.error}`;
                fullResponseText += visibleError;
                displayedResponse += visibleError;
                setMessages((prev) =>
                  prev.map((msg) =>
                    msg.id === assistantMessage.id
                      ? { ...msg, content: displayedResponse, isLoading: false }
                      : msg
                  )
                );
              }
            } catch (err) {
              console.error('Partial buffer line parse skipped', err);
            }
          }
        }
      }
    } catch (err) {
      if (err?.name === 'AbortError') {
        const stoppedText = fullResponseText.trim() || displayedResponse.trim() || 'Stopped.';
        fullResponseText = stoppedText;
        displayedResponse = stoppedText;
      } else {
        const refusal = err?.refusal === true;
        if (!refusal) {
          console.error(err);
          window.dispatchEvent(new CustomEvent('smaran:pet-state', { detail: { state: 'failed', message: 'Something went wrong' } }));
        }
        const errMsg = refusal ? err.message : `Request failed: ${err.message || 'Unable to communicate with the AI model.'}`;
        fullResponseText = errMsg;
        displayedResponse = errMsg;
        setMessages((prev) =>
          prev.map((msg) =>
            msg.id === assistantMessage.id
              ? { ...msg, content: errMsg, isLoading: false, ...(refusal ? { isRefusal: true } : {}) }
              : msg
          )
        );
      }
    } finally {
      if (chatAbortRef.current === chatController) chatAbortRef.current = null;
      if (typewriterTimerRef.current) {
        clearInterval(typewriterTimerRef.current);
        typewriterTimerRef.current = null;
      }
      const finalResult = fullResponseText.trim() || displayedResponse.trim();
      incomingQueueRef.current = [];
      const fallbackNotice = selectedLanguage === 'hi'
        ? "मॉडल से कोई उत्तर प्राप्त नहीं हुआ। कृपया पुनः प्रयास करें या मॉडल की स्थिति जांचें।"
        : "No response was returned by the model. Please check the model status and retry.";
      setMessages((prev) =>
        prev.map((msg) =>
          msg.id === assistantMessage.id
            ? { ...msg, content: finalResult || msg.content || fallbackNotice, isLoading: false, writing: false }
            : msg
        )
      );
      releaseSend(mySend);
      haptic(finalResult ? 'success' : 'error');
      // The companion reacts to what was said, not only that something was.
      {
        const mood = moodFromReply(finalResult);
        window.dispatchEvent(new CustomEvent('smaran:pet-state', { detail: { state: mood, message: MOOD_MESSAGES[mood] || '' } }));
      }
      if (isVoiceModeOpenRef.current && voiceSession === voiceSessionRef.current) {
        const finalVoiceReply = finalResult || (selectedLanguage === 'hi' ? "मॉडल से कोई उत्तर नहीं मिला। कृपया मॉडल या API स्थिति जाँचें।" : "The selected model returned no answer. Please check its runtime or API status.");
        setVoiceAiResponse(finalVoiceReply);
        if (voiceStream && finalResult) {
          // Most of it is already playing; hand over the rest.
          voiceStream.push(fullResponseText.slice(spokenUpto));
          voiceStream.end();
        } else if (autoSpeakEnabled && audioEnabled) {
          speakText(finalVoiceReply, selectedLanguage);
        }
      }
    }
  };

  // Speak a J.A.R.V.I.S. reply directly (bypasses the chat model) and surface it
  // in the voice bubble. Used for desktop/OS control confirmations & results.
  const emitVoiceReply = (spokenText) => {
    if (!spokenText || !isVoiceModeOpenRef.current) return;
    setVoiceAiResponse(spokenText);
    if (autoSpeakEnabled && audioEnabled) {
      speakText(spokenText, selectedLanguage);
    }
  };

  // Carry out a workspace control the user asked for by voice. These live in the
  // browser, so the backend only names the action and speaks the confirmation.
  const applyVoiceUiAction = (action) => {
    switch (action) {
      case 'attach_files':
        fileInputRef.current?.click();
        break;
      case 'upload_folder':
        folderInputRef.current?.click();
        break;
      case 'rag_on':
        setIsRagEnabled(true);
        break;
      case 'rag_off':
        setIsRagEnabled(false);
        break;
      case 'web_on':
        setIsWebSearchEnabled(true);
        break;
      case 'web_off':
        setIsWebSearchEnabled(false);
        break;
      // Camera and screen live inside the voice session, which is a sibling
      // component, so it is told rather than reached into. The browser will
      // not open either without your click - a page cannot start a camera or
      // choose a window on its own - so these open the picker and the
      // permission prompt, and the last step stays yours.
      case 'camera_on':
      case 'camera_off':
      case 'screen_share_on':
      case 'screen_share_off':
        window.dispatchEvent(new CustomEvent('smaran:vision', {
          detail: {
            mode: action.startsWith('camera') ? 'camera' : 'screen',
            on: action.endsWith('_on'),
          },
        }));
        break;
      // Picture-in-picture shrinks and pins the real desktop window, so you
      // can work in another application while this keeps listening.
      case 'pip_on':
      case 'pip_off':
        fetch(`${API_BASE}/api/window/pip`, {
          method: 'POST',
          credentials: 'include',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ on: action === 'pip_on' }),
        }).then(() => {
          // A pinned 420x560 window showing the full workspace is unusable -
          // there is no room for a sidebar, a chat and a telemetry panel. The
          // small window is the assistant, so entering it opens her and
          // leaving it puts everything back.
          document.documentElement.classList.toggle('sm-pip', action === 'pip_on');
          if (action === 'pip_on') openVoiceMode();
        }).catch(() => {});
        break;
      case 'clear_chat':
        handleClearCurrentChat();
        break;
      case 'new_chat':
        setMessages([]);
        break;
      default:
        break;
    }
  };

  // Detect affirmative / negative words across the supported voice languages so a
  // spoken "yes / haan / ठीक है / no / nahi" can confirm or cancel a pending action.
  const AFFIRMATIVE_WORDS = ['yes', 'yeah', 'yep', 'yup', 'confirm', 'confirmed', 'ok', 'okay', 'sure', 'do it', 'go ahead', 'proceed', 'haan', 'haa', 'ha', 'ji', 'karo', 'kar do', 'kardo', 'theek hai', 'thik hai', 'हाँ', 'हां', 'करो', 'ठीक', 'ठीक है', 'હા', 'ஆம்', 'అవును', 'ಹೌದು'];
  const NEGATIVE_WORDS = ['no', 'nope', 'cancel', 'stop', 'dont', "don't", 'do not', 'nahi', 'nahin', 'mat', 'ruko', 'rehne do', 'नहीं', 'ना', 'मत', 'रुको', 'நো', 'இல்லை', 'కాదు', 'ಬೇಡ'];
  const matchesWord = (text, words) => {
    const t = ` ${text.toLowerCase().replace(/[.,!?]/g, ' ').replace(/\s+/g, ' ').trim()} `;
    return words.some((w) => t.includes(` ${w} `));
  };

  // Try to handle the utterance as a desktop/OS control command. Returns true if
  // it was handled (executed or a confirmation was requested), so the caller can
  // skip the conversational model.
  // When the screen was last looked at for a spoken question. The question
  // straight after it - "and this button?" - is about the same screen.
  const lastScreenLookRef = useRef(0);
  // A question the desktop asked back ("What should I draw?"): the next thing
  // said answers it. Used once, and only within a minute.
  const desktopFollowupRef = useRef({ kind: '', at: 0 });

  const tryVoiceDesktopCommand = async (queryText) => {
    const voiceSession = voiceSessionRef.current;
    const sessionActive = () => isVoiceModeOpenRef.current && voiceSession === voiceSessionRef.current;
    // 1) Resolve any pending yes/no confirmation first.
    const pending = pendingVoiceCommandRef.current;
    if (pending) {
      if (matchesWord(queryText, NEGATIVE_WORDS)) {
        pendingVoiceCommandRef.current = null;
        emitVoiceReply(selectedLanguage === 'en' ? 'Cancelled.' : 'Action cancelled.');
        return true;
      }
      if (matchesWord(queryText, AFFIRMATIVE_WORDS)) {
        pendingVoiceCommandRef.current = null;
        try {
          const res = await fetch(`${API_BASE}/api/desktop/voice-command`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
            body: JSON.stringify({ text: pending.text, language: selectedLanguage, confirmed: true }),
          });
          const data = await res.json();
          if (!sessionActive()) return true;
          emitVoiceReply(data?.message || 'Done.');
        } catch  {
          if (sessionActive()) emitVoiceReply(selectedLanguage === 'en' ? 'That action could not be completed.' : 'Action could not be completed.');
        }
        return true;
      }
      // Neither yes nor no: drop the stale pending command and fall through.
      pendingVoiceCommandRef.current = null;
    }

    // 2) Detect + run a fresh control command.
    /* Not on a phone with no computer. This posts to the machine's own
       control bridge; without one the app's file server answers with its own
       page, res.ok is true, and the JSON parse throws into the catch below.
       It reached the right answer by falling over, every single utterance. */
    if (noBackend()) return false;
    try {
      const res = await fetch(`${API_BASE}/api/desktop/voice-command`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({
          text: queryText,
          language: selectedLanguage,
          confirmed: false,
          screen_followup: Date.now() - lastScreenLookRef.current < 90000,
          followup: Date.now() - desktopFollowupRef.current.at < 60000 ? desktopFollowupRef.current.kind : '',
        }),
      });
      desktopFollowupRef.current = { kind: '', at: 0 };
      if (!res.ok) return false;
      const data = await res.json();
      lastScreenLookRef.current = data?.action === 'ask_screen' && data?.success ? Date.now() : 0;
      if (data?.followup) desktopFollowupRef.current = { kind: data.followup, at: Date.now() };
          if (!sessionActive()) return true;
      if (!data?.handled) return false;
      if (data.ui_action) {
        applyVoiceUiAction(data.ui_action);
      }
      if (data.requires_confirmation) {
        pendingVoiceCommandRef.current = { text: queryText };
      }
      emitVoiceReply(data.message || 'Done.');
      return true;
    } catch  {
      // Bridge unreachable (e.g. host agent unavailable) — fall back to chat.
      return false;
    }
  };

  /* ---------------------------------------------------------------------
     Do what is asked, in chat and in Speak (backend app/act.py).

     "Chrome kholo", "resume dhoondo", "is chat ko delete karo" got
     instructions back - how to do it yourself. Now a request to *do*
     something on the computer runs on the Whole computer engine (exact tasks
     directly, the rest on screen with the mouse and keyboard, asking before
     money, passwords, sending and power); SMARAN's own controls are done by
     the app; "make a website" goes to Design Studio. Questions still go to
     the chat model. Deleting this chat or all history asks first.
     --------------------------------------------------------------------- */
  // The question the computer asked at the end of a run: the next thing said
  // answers it, and the task carries on.
  const pendingComputerRef = useRef(null);
  // A delete waiting for a spoken yes.
  const pendingAppActionRef = useRef(null);

  const classifySaid = async (text) => {
    if (noBackend()) return null;
    try {
      const res = await fetch(`${API_BASE}/api/computer/classify`, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ text, screen_followup: Date.now() - lastScreenLookRef.current < 90000 }),
      });
      if (!res.ok) return null;
      const data = await res.json();
      return data?.kind ? data : null;
    } catch {
      // The computer did not answer at all - not "this is a question".
      return { unreachable: true };
    }
  };

  const SETTINGS_NAMES = {
    general: 'General', account: 'Account', appearance: 'Appearance', voice: 'Voice & Speech',
    computer_use: 'Capabilities', git: 'SMARAN Code', cowork: 'Cowork', desktop_general: 'General (Desktop)',
    shortcuts: 'Shortcuts', models: 'Model Matrix', analytics: 'System Performance', updates: 'Software Updates',
    developer: 'Developer', provider: 'AI Provider', memory: 'Memory', gateway: 'Gateway & Bots',
    sandbox: 'Sandbox & Security', connections: 'Connectors & Devices',
  };

  // SMARAN's own controls. Returns what to say; deletes are confirmed first.
  const runAppAction = async (act, { voice, confirmed = false } = {}) => {
    const destructive = act.action === 'delete_chat' || act.action === 'clear_history';
    if (destructive && !confirmed) {
      const what = act.action === 'delete_chat'
        ? 'delete this chat'
        : 'delete every chat in your history';
      if (voice) {
        pendingAppActionRef.current = { act, at: Date.now() };
        return `Should I ${what}? It cannot be undone. Say yes to confirm, or no to cancel.`;
      }
      if (!window.confirm(`SMARAN will ${what}. This cannot be undone. Continue?`)) return 'Cancelled - nothing was deleted.';
    }
    switch (act.action) {
      case 'open_settings':
        window.dispatchEvent(new CustomEvent('smaran:app-action', { detail: { action: 'open_settings', tab: act.tab } }));
        return `Opened Settings → ${SETTINGS_NAMES[act.tab] || 'General'}.`;
      case 'new_chat':
        window.dispatchEvent(new CustomEvent('smaran:app-action', { detail: { action: 'new_chat' } }));
        return 'Started a new chat.';
      case 'delete_chat':
        window.dispatchEvent(new CustomEvent('smaran:app-action', { detail: { action: 'delete_chat' } }));
        return 'Deleted this chat.';
      case 'clear_history':
        window.dispatchEvent(new CustomEvent('smaran:app-action', { detail: { action: 'clear_history' } }));
        return 'Cleared your chat history.';
      case 'web_on':
        enableWebSearch(true);
        return 'Web search is on.';
      case 'web_off':
        enableWebSearch(false);
        return 'Web search is off.';
      case 'theme_dark':
        setTheme('dark');
        return 'Switched SMARAN to dark mode.';
      case 'theme_light':
        setTheme('light');
        return 'Switched SMARAN to light mode.';
      default:
        return '';
    }
  };

  // A task on the computer, shown step by step in the reply `assistantId`.
  const runComputerTask = async (goal, assistantId, { voice } = {}) => {
    const show = (content) => setMessages((prev) => prev.map((m) => (
      m.id === assistantId ? { ...m, content, isLoading: false, isAction: true } : m)));
    show(computerTaskMessage(goal, [], 'Starting…', null));
    let out;
    try {
      const res = await fetch(`${API_BASE}/api/computer/run`, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ goal: goal.slice(0, 2000) }),
      });
      if (!res.ok) {
        let detail = '';
        try { detail = (await res.json()).detail || ''; } catch { /* not JSON */ }
        out = { steps: [], error: detail || `The computer could not be reached (HTTP ${res.status}).` };
      } else {
        out = await readComputerRun(res, (steps, status) => show(computerTaskMessage(goal, steps, status, null)));
      }
    } catch (err) {
      out = { steps: [], error: `The computer could not be reached: ${err?.message || err}` };
    }
    show(computerTaskMessage(goal, out.steps || [], '', out));
    pendingComputerRef.current = out.question ? { goal, question: out.question, at: Date.now() } : null;
    const spoken = computerTaskSpoken(out);
    if (voice) emitVoiceReply(spoken);
    return spoken;
  };

  /**
   * Handle `text` if it asks for something to be done. Returns true when it
   * was (the reply is in the chat, and spoken in Speak).
   */
  const doIfAsked = async (text, { voice = false, assistantId: existing = '' } = {}) => {
    const said = String(text || '').trim();
    if (!said || noBackend()) return false;

    // A spoken yes/no for a delete that was asked about.
    const waiting = pendingAppActionRef.current;
    if (waiting && Date.now() - waiting.at < 120000) {
      pendingAppActionRef.current = null;
      if (matchesWord(said, NEGATIVE_WORDS)) { emitVoiceReply('Cancelled - nothing was deleted.'); return true; }
      if (matchesWord(said, AFFIRMATIVE_WORDS)) {
        emitVoiceReply(await runAppAction(waiting.act, { voice, confirmed: true }));
        return true;
      }
    }

    // The answer to a question the computer asked: the task carries on.
    let act = null;
    const asked = pendingComputerRef.current;
    if (asked && Date.now() - asked.at < 10 * 60000) {
      pendingComputerRef.current = null;
      if (matchesWord(said, NEGATIVE_WORDS)) {
        if (voice) emitVoiceReply('Okay, I have left it there.');
        return voice;
      }
      act = { kind: 'computer', task: `${asked.goal}\n\nYou asked: ${asked.question}\nThe owner answered: ${said}` };
    }
    if (!act) act = await classifySaid(said);
    if (act?.unreachable) {
      // Asked for the computer, and the computer is not answering: said as it
      // is, never left to a model that may claim it was done.
      if (/\b(pc|computer|laptop|desktop)\b/i.test(said)) {
        const reply = 'Your computer is not answering right now, so nothing was done on it. Check that SMARAN is open there, then try again.';
        const id = existing || `assistant-act-${Date.now()}`;
        if (existing) {
          setMessages((prev) => prev.map((m) => (m.id === id ? { ...m, content: reply, isLoading: false, isAction: true } : m)));
        } else {
          setMessages((prev) => [...prev, { id: `user-${Date.now()}`, role: 'user', content: said },
            { id, role: 'assistant', content: reply, isLoading: false, isAction: true }]);
        }
        if (voice) emitVoiceReply(reply);
        return true;
      }
      return false;
    }
    if (!act) return false;

    if (act.kind === 'build') {
      if (voice) closeVoiceMode();
      if (existing) {
        setMessages((prev) => prev.map((m) => (m.id === existing
          ? { ...m, content: 'Opening Design Studio - it is building this now.', isLoading: false, isAction: true } : m)));
      }
      handOffToStudio('design', said);
      return true;
    }

    // Typed in chat, the turn is already on screen; said in Speak, it is added.
    const assistantId = existing || `assistant-act-${Date.now()}`;
    if (!existing) {
      const user = { id: `user-${Date.now()}`, role: 'user', content: said };
      setMessages((prev) => [...prev, user, { id: assistantId, role: 'assistant', content: '', isLoading: true }]);
    }
    if (act.kind === 'screen') {
      // Answered by looking at the screen, the same way Speak does it.
      let reply = act.off || '';
      if (!reply) {
        try {
          const res = await fetch(`${API_BASE}/api/desktop/voice-command`, {
            method: 'POST',
            credentials: 'include',
            headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
            body: JSON.stringify({ text: said, language: selectedLanguage, confirmed: false,
              screen_followup: Date.now() - lastScreenLookRef.current < 90000 }),
          });
          const data = await res.json().catch(() => ({}));
          lastScreenLookRef.current = data?.action === 'ask_screen' && data?.success ? Date.now() : 0;
          reply = data?.message || 'I could not look at the screen just now.';
        } catch {
          reply = 'I could not look at the screen just now.';
        }
      }
      setMessages((prev) => prev.map((m) => (m.id === assistantId ? { ...m, content: reply, isLoading: false, isAction: true } : m)));
      if (voice) emitVoiceReply(reply);
      return true;
    }
    if (act.kind === 'app') {
      const reply = await runAppAction(act, { voice });
      setMessages((prev) => prev.map((m) => (m.id === assistantId ? { ...m, content: reply, isLoading: false, isAction: true } : m)));
      if (voice) emitVoiceReply(reply);
      return true;
    }
    if (act.kind === 'computer') {
      if (act.off) {
        setMessages((prev) => prev.map((m) => (m.id === assistantId ? { ...m, content: act.off, isLoading: false, isAction: true } : m)));
        if (voice) emitVoiceReply(act.off);
        return true;
      }
      // Said on the phone, about the phone: the phone did not know how, so it
      // is said plainly - never done on the paired PC behind the person's
      // back ("battery kitni hai" would have read the PC's battery).
      if (isNativeApp() && !/\b(pc|computer|laptop|desktop)\b/i.test(said)) {
        const reply = 'I can\'t do that on this phone yet. To have it done on your computer, say "on my PC" - for example "PC par Chrome kholo".';
        setMessages((prev) => prev.map((m) => (m.id === assistantId ? { ...m, content: reply, isLoading: false, isAction: true } : m)));
        if (voice) emitVoiceReply(reply);
        return true;
      }
      if (voice) emitVoiceReply('On it.');
      await runComputerTask(act.task || said, assistantId, { voice });
      return true;
    }
    return false;
  };

  // In a Gemini Live call, Gemini asks for SMARAN's own controls through
  // smaran:live-control (HackerVoiceAssistant). Done like a typed request: a
  // delete is confirmed on screen first, whatever Gemini says.
  const liveControlRef = useRef(null);
  liveControlRef.current = (detail) => {
    if (!detail?.action) return;
    runAppAction({ kind: 'app', action: detail.action, tab: detail.tab }, { voice: false });
  };
  useEffect(() => {
    const onLive = (event) => liveControlRef.current?.(event.detail || {});
    window.addEventListener('smaran:live-control', onLive);
    return () => window.removeEventListener('smaran:live-control', onLive);
  }, []);

  /* A question about what the camera sees, asked aloud in the call (the
     Vision button). Answered from the frame; a question that needs facts the
     picture cannot hold ("ye kitne ka hai", "kisne banaya") is looked up
     first without saying so. Spoken back, like the rest of the call. */
  const handleSendVisionPrompt = async (queryText, imageBase64) => {
    const voiceSession = voiceSessionRef.current;
    const question = String(queryText || '').trim();
    if (!question || !imageBase64) return;
    setVoiceAiResponse('');
    const stillHere = () => isVoiceModeOpenRef.current && voiceSession === voiceSessionRef.current;
    const lookUp = needsWeb(question) && navigator.onLine !== false;
    const spokenRule = 'The answer will be spoken aloud: two or three short sentences, no lists or markdown, in the '
      + 'same language and script as the question. Answer only from what is visible and the facts given; if you '
      + 'cannot tell what something is, say so plainly instead of guessing.';
    let answer = '';
    // Say what is being waited on, with a clock, from the first moment: the
    // call sat on "Looking closely..." for minutes with no sign of progress.
    setVisionStage('reading');
    let toldLoading = false;
    const onStage = (stage) => {
      if (!stillHere()) return;
      setVisionStage(stage);
      // Loading a phone model takes tens of seconds the first time: say so
      // aloud once, so a silent wait is not taken for a dead call.
      if (stage === 'loading' && !toldLoading && autoSpeakEnabled) {
        toldLoading = true;
        speakText(selectedLanguage === 'hi'
          ? 'एक मिनट, फ़ोन का मॉडल लोड हो रहा है।'
          : 'One moment, the phone model is loading.', selectedLanguage);
      }
    };
    // Spoken a sentence at a time as it is written, the way a voice answer is
    // (answerOnDevice): before, nothing was said until the whole reply had
    // arrived, so every question about the camera ended in a long silence.
    let visionVoice = null;
    let spokenUpto = 0;
    let sofar = '';
    const speakAsWritten = () => {
      if (!autoSpeakEnabled || !stillHere()) return;
      const finished = /^[\s\S]*[.!?।](?=\s)/.exec(sofar.slice(spokenUpto));
      if (!finished || finished[0].trim().length < (spokenUpto ? 40 : 12)) return;
      visionVoice = visionVoice || createSpeechStream(selectedLanguage);
      if (!visionVoice) return;
      visionVoice.push(finished[0]);
      spokenUpto += finished[0].length;
    };
    try {
      if (noBackend()) {
        // Who is answering: without it the model introduced itself as "a large
        // language model" in the middle of a call with Myra.
        const system = voicePersonaRule(localStorage.getItem('sm_voice_persona'))
          + '\nYou are looking through the user\'s phone camera right now. ' + spokenRule;
        let facts = '';
        // On a phone model, naming the subject first is a whole second pass
        // over the picture (tens of seconds); the question alone is searched.
        const onPhoneModel = standalone.getProvider() === 'phone';
        if (lookUp && onPhoneModel) {
          setVisionStage('searching');
          facts = await phoneWebFacts(question);
        } else if (lookUp) {
          setVisionStage('searching');
          const named = await standalone.streamVisionReply({
            imageBase64,
            prompt: 'Name the main thing in this picture as a web search query: brand, model, title or readable text if visible. At most 12 words. Reply with the query only, or NONE.',
          }).catch(() => null);
          const subject = String(named?.text || '').split('\n')[0].replace(/^none\b.*/i, '').trim();
          facts = await phoneWebFacts(`${subject} ${question}`.trim());
        }
        setVisionStage('reading');
        const res = await standalone.streamVisionReply({
          imageBase64,
          prompt: question,
          systemPrompt: facts ? `${system}\n\n${voiceFactsRule(facts)}` : system,
          onStage,
          onToken: (chunk) => {
            if (!stillHere()) return;
            if (chunk) setVisionStage('writing');
            sofar += chunk;
            setVoiceAiResponse(sofar);
            speakAsWritten();
          },
        });
        answer = String(res?.text || '').trim();
      } else {
        setVisionStage(lookUp ? 'searching' : 'sending');
        const res = await fetchWithAuth(`${API_BASE}/api/studio/live-vision/ask`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ image_base64: imageBase64, prompt: question, voice: true, web: lookUp }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(data.detail || `Vision failed (${res.status}).`);
        answer = String(data.answer || '').trim();
      }
    } catch (err) {
      answer = selectedLanguage === 'hi'
        ? 'माफ़ कीजिए, कैमरे की तस्वीर अभी देख नहीं पाई।'
        : `Sorry, I could not look at the camera just now. ${err?.message || ''}`.trim();
    } finally {
      setVisionStage('');
    }
    if (!stillHere()) {
      visionVoice?.end?.();
      return;
    }
    if (!answer) answer = selectedLanguage === 'hi' ? 'मुझे साफ़ दिखाई नहीं दिया, कैमरा थोड़ा पास लाइए।' : 'I could not see that clearly. Try holding the camera a little closer.';
    setVoiceAiResponse(answer);
    if (visionVoice) {
      // The rest of what was written, after the last sentence already spoken.
      const rest = sofar.slice(spokenUpto);
      if (rest.trim()) visionVoice.push(rest);
      visionVoice.end();
    } else {
      speakText(answer, selectedLanguage);
    }
  };

  const handleSendVoicePrompt = async (queryText) => {
    const voiceSession = voiceSessionRef.current;
    if (!queryText || !queryText.trim()) return;
    const query = queryText.trim();
    setVoiceAiResponse('');

    // On the phone, do it on the phone.
    //
    // Ahead of the desktop path because this runs inside the Android app, and
    // "Chrome kholo" said into the phone means this phone - not the paired
    // desktop, and certainly not a paragraph explaining how to open Chrome on
    // Windows, which is what a model answered before this existed.
    const onDevice = await handleIfDeviceCommand(query);
    if (!isVoiceModeOpenRef.current || voiceSession !== voiceSessionRef.current) return;
    if (onDevice) {
      setVoiceAiResponse(onDevice.spoken);
      // A song or video just started. Speaking the confirmation, or leaving
      // the call listening, takes audio focus and pauses it - the video that
      // was asked for stopped four seconds in. So the call steps aside, the
      // way an assistant goes quiet after "play X"; "pause" or "next"
      // said later works the moment the mic is opened again.
      if (onDevice.startsPlayback) {
        closeVoiceMode();
      } else {
        speakNativeText(onDevice.spoken);
      }
      return;
    }

    // "Make a website for my bakery", "ek sunset ki image banao": made by the
    // studio for it, not described by the chat model. The call closes so the
    // studio can be seen, and the job starts there with these words.
    const creation = detectCreateRequest(query);
    if (creation) {
      const studio = { design: 'SMARAN Design', images: 'Image Studio', videos: 'Video Studio' }[creation.view];
      window.dispatchEvent(new CustomEvent('smaran:pet-state', {
        detail: { state: 'waving', message: `Making it in ${studio}.` },
      }));
      closeVoiceMode();
      handOffToStudio(creation.view, creation.prompt);
      return;
    }

    // Something to do - on the computer, or one of SMARAN's own controls.
    if (await doIfAsked(query, { voice: true })) return;
    if (!isVoiceModeOpenRef.current || voiceSession !== voiceSessionRef.current) return;

    // Otherwise, try to fulfil the utterance as a hands-free desktop/OS command.
    const handled = await tryVoiceDesktopCommand(query);
    if (handled || !isVoiceModeOpenRef.current || voiceSession !== voiceSessionRef.current) return;
    // Otherwise answer conversationally with the selected model.
    await handleSend(null, query, true);
  };

  const telemetrySource = String(telemetry?.telemetry_source || '');
  const hasHostTelemetry = telemetrySource === 'host_bridge' || telemetrySource.endsWith('_host_bridge');
  const reportedOs = clientDevice?.os || 'OS not reported';
  const reportedDevice = clientDevice?.deviceName || clientDevice?.deviceType || 'Browser client';

  return (
    <div className="chat-workspace flex flex-col h-full min-w-0 min-h-0 bg-zinc-50/50 dark:bg-[#0c0c0e]/40 relative overflow-hidden transition-colors duration-300"
         onDragEnter={(e) => { if (!hasFiles(e)) return; e.preventDefault(); dragDepth.current += 1; setDropping(true); }}
         onDragOver={(e) => { if (!hasFiles(e)) return; e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; }}
         onDragLeave={(e) => { if (!hasFiles(e)) return; dragDepth.current = Math.max(0, dragDepth.current - 1); if (!dragDepth.current) setDropping(false); }}
         onDrop={(e) => { if (!hasFiles(e)) return; e.preventDefault(); dragDepth.current = 0; setDropping(false); uploadDropped(e.dataTransfer.files); }}>
      {dropping && (
        <div className="pointer-events-none absolute inset-3 z-[60] flex items-center justify-center rounded-3xl border-2 border-dashed border-indigo-400 bg-indigo-500/10 backdrop-blur-sm">
          <div className="rounded-2xl bg-white/90 px-6 py-4 text-center shadow-xl dark:bg-zinc-900/90">
            <p className="text-sm font-black text-indigo-600 dark:text-indigo-300">Drop files to add them to this chat</p>
            <p className="mt-1 text-xs text-zinc-600 dark:text-zinc-400">Documents, code, pictures, audio and video - several at once</p>
          </div>
        </div>
      )}
      {/* Background glows  clamped so they never cause horizontal scroll */}
      <div className="absolute inset-0 overflow-hidden pointer-events-none z-0">
        <div className="absolute top-[45%] left-[55%] -translate-x-1/2 -translate-y-1/2 w-[400px] sm:w-[700px] h-[400px] sm:h-[700px] rounded-full blur-[120px] sm:blur-[160px] animate-drift-1 bg-[radial-gradient(circle,rgba(99,102,241,0.12)_0%,rgba(139,92,246,0.18)_40%,transparent_70%)] dark:bg-[radial-gradient(circle,rgba(79,70,229,0.2)_0%,rgba(139,92,246,0.3)_40%,transparent_70%)]" />
        <div className="absolute top-[30%] left-[25%] w-[300px] sm:w-[500px] h-[300px] sm:h-[500px] rounded-full blur-[80px] sm:blur-[120px] animate-drift-2 bg-[radial-gradient(circle,rgba(59,130,246,0.08)_0%,rgba(6,182,212,0.1)_50%,transparent_70%)] dark:bg-[radial-gradient(circle,rgba(30,58,138,0.18)_0%,rgba(15,118,110,0.15)_50%,transparent_70%)]" />
        <div className="absolute bottom-[15%] right-[20%] w-[250px] sm:w-[400px] h-[250px] sm:h-[400px] rounded-full blur-[90px] sm:blur-[130px] animate-drift-1 bg-[radial-gradient(circle,rgba(236,72,153,0.06)_0%,rgba(168,85,247,0.08)_50%,transparent_70%)] dark:bg-[radial-gradient(circle,rgba(236,72,153,0.12)_0%,rgba(168,85,247,0.18)_50%,transparent_70%)]" />
      </div>

      {/* 3D Glowing Top Engine Banner */}
      <div className="engine-banner px-4 sm:px-6 py-2.5 sm:py-3 bg-white/80 dark:bg-zinc-950/60 backdrop-blur-xl border-b border-zinc-200 dark:border-zinc-800/80 flex flex-row items-center justify-between text-[11px] sm:text-xs text-zinc-800 dark:text-zinc-300 select-none font-bold transition-all duration-300 gap-3 overflow-hidden shrink-0 relative z-10 shadow-xs">
        <div className="flex items-center gap-2.5 min-w-0">
          {/* A phone on its side has ~300px of height, and the SMARAN header
              above this bar took 42 of them for a logo and this one button.
              In that position the header is hidden and the button is here. */}
          <button
            type="button"
            onClick={() => window.dispatchEvent(new CustomEvent('smaran:open-nav'))}
            className="sm-landscape-nav hidden w-8 h-8 shrink-0 items-center justify-center rounded-lg bg-zinc-100 dark:bg-zinc-800/90 border border-zinc-200 dark:border-zinc-700 text-zinc-600 dark:text-zinc-300"
            aria-label="Open navigation menu"
          >
            <Menu className="w-4 h-4" />
          </button>
          <div className="relative flex items-center justify-center shrink-0">
            <span className="absolute w-3 h-3 rounded-full bg-indigo-500 animate-ping opacity-75" />
            <Sparkles className="relative w-4 h-4 text-indigo-600 dark:text-indigo-400 filter drop-shadow-[0_0_8px_rgba(99,102,241,0.8)]" />
          </div>
          <div className="flex items-center gap-2 min-w-0">
            <span className="hidden sm:inline shrink-0 text-zinc-600 dark:text-zinc-400 font-mono text-[10px] sm:text-xs uppercase tracking-wider">AI Engine:</span>
            {/* On the phone this said "LOCAL · Auto Router" no matter what was
                answering, which is neither local nor a router - the request
                goes straight to one provider and one model. It says which,
                and opens the picker, so changing either does not mean a trip
                through Settings. */}
            {noBackend() ? (
              <button
                type="button"
                onClick={openModelSheet}
                className="relative h-8 inline-flex items-center px-2.5 rounded-xl bg-indigo-50 dark:bg-gradient-to-r dark:from-zinc-900 dark:via-indigo-950/40 dark:to-zinc-900 border border-indigo-200 dark:border-indigo-500/40 text-indigo-950 dark:text-white font-extrabold font-mono text-[10px] sm:text-xs shadow-xs hover:border-indigo-400 transition-all cursor-pointer min-w-0 shrink max-w-[45vw] sm:max-w-none overflow-hidden"
                title={deviceChoice.model ? `${providerLabel(deviceChoice.provider)} · ${deviceChoice.model}` : 'Choose a provider and model'}
              >
                <span className={`w-1.5 h-1.5 rounded-full mr-1.5 ${deviceChoice.model ? 'bg-emerald-500 dark:bg-emerald-400 animate-pulse' : 'bg-amber-500'}`} />
                <span className="min-w-0 whitespace-normal break-all text-left leading-tight" title={deviceChipLabel()}>
                  {deviceChoice.model || deviceChipLabel()}
                </span>
                <ChevronDown className="w-3 h-3 ml-1 shrink-0 opacity-70" />
              </button>
            ) : (
              /* It looked like a button - a bordered chip with a pointer
                 cursor - and did nothing. "Auto Router" chooses for you, and
                 there was no way from here to choose yourself. It opens the
                 Model Matrix, which is where the models this machine can run
                 are listed. */
              <button
                type="button"
                /* onOpenModelHub, not a custom event. The event I first used
                   here - smaran:navigate - already had a listener that sends
                   the app back to the conversation, so clicking the chip on a
                   phone-width window emptied the screen and left a lone Back
                   bar. The prop was there all along. */
                onClick={onOpenModelHub}
                className="relative h-8 inline-flex items-center px-2.5 rounded-xl bg-indigo-50 dark:bg-gradient-to-r dark:from-zinc-900 dark:via-indigo-950/40 dark:to-zinc-900 border border-indigo-200 dark:border-indigo-500/40 text-indigo-950 dark:text-white font-extrabold font-mono text-[10px] sm:text-xs shadow-xs hover:border-indigo-400 transition-all cursor-pointer min-w-0 shrink max-w-[45vw] sm:max-w-none overflow-hidden"
                title={`${activeModelDisplay} — click to choose a model`}
              >
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 dark:bg-emerald-400 animate-pulse mr-1.5" />
                {/* On a phone the "LOCAL · " prefix took the whole chip and it
                    wrapped to "LOCAL / · …" - the model's name never showed. */}
                {(() => {
                  const [where, ...rest] = String(activeModelDisplay).split(' · ');
                  const name = rest.join(' · ');
                  return name ? (
                    // Not `truncate`: on a phone that becomes two lines (index.css).
                    <span className="min-w-0 overflow-hidden text-ellipsis whitespace-nowrap">
                      <span className="hidden sm:inline">{where} · </span>{name}
                    </span>
                  ) : <span className="min-w-0 overflow-hidden text-ellipsis whitespace-nowrap">{where}</span>;
                })()}
                <ChevronDown className="w-3 h-3 ml-1 shrink-0 opacity-70" />
              </button>
            )}
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {/* Clear Current Chat */}
          <ShareConversation messages={messages} />
          {messages.length > 0 && (
            <button
              onClick={handleClearCurrentChat}
              title="Clear current conversation"
              className="h-8 w-8 md:w-auto md:px-2.5 rounded-xl bg-orange-50 dark:bg-zinc-900 hover:bg-orange-100 dark:hover:bg-rose-950/50 border border-orange-200 dark:border-zinc-800 text-orange-600 dark:text-rose-400 hover:text-orange-700 dark:hover:text-rose-300 shadow-xs hover:scale-105 active:scale-95 transition-all cursor-pointer flex items-center justify-center gap-1.5 font-bold text-xs shrink-0"
            >
              <Trash2 className="w-4 h-4 shrink-0" />
              <span className="hidden md:inline text-[11px]">Clear Chat</span>
            </button>
          )}

          {/* Performance Panel Toggle.
              Hidden when the panel itself has been set to Hidden in Settings:
              the button used to stay, and pressing it did nothing at all,
              because the panel is gated on that setting further up. */}
          {onTogglePanel && performancePosition !== 'hidden' && !isPhone() && (
            <button
              data-testid="performance-toggle"
              onClick={onTogglePanel}
              title="Toggle Performance Panel"
              className="hidden md:flex p-2 rounded-xl bg-indigo-50 dark:bg-zinc-900 hover:bg-indigo-100 dark:hover:bg-indigo-950/50 border border-indigo-200 dark:border-zinc-800 text-indigo-600 dark:text-indigo-400 hover:text-indigo-700 dark:hover:text-indigo-300 shadow-xs hover:scale-105 transition-all cursor-pointer items-center gap-1.5 font-bold text-xs"
            >
              <LayoutDashboard className="w-4 h-4" />
              <span className="hidden md:inline text-[11px]">Performance</span>
            </button>
          )}

          {/* Float the whole app above your other windows. This is not
              picture-in-picture and does not pretend to be: everything stays -
              sidebar, chat, panels - the window is just smaller and on top.
              Picture-in-picture is the assistant alone, and lives inside her.
              Only offered where there is a real window to pin; in a browser a
              page cannot float over other applications. */}
          {windowPinnable && (
            <button
              onClick={toggleFloating}
              title={floatingOn
                ? 'Back to the normal window'
                : 'Keep SMARAN.AI above your other windows'}
              className={`flex p-2 rounded-xl border shadow-xs hover:scale-105 transition-all cursor-pointer items-center gap-1.5 font-bold text-xs ${
                floatingOn
                  ? 'bg-indigo-600 border-indigo-500 text-white'
                  : 'bg-indigo-50 dark:bg-zinc-900 hover:bg-indigo-100 dark:hover:bg-indigo-950/50 border-indigo-200 dark:border-zinc-800 text-indigo-600 dark:text-indigo-400'
              }`}
            >
              <PictureInPicture2 className="w-4 h-4" />
              <span className="hidden lg:inline text-[11px]">{floatingOn ? 'Dock' : 'Float'}</span>
            </button>
          )}
        </div>
      </div>

      {/* Single Row Real-Time Hardware & Speed Telemetry Ribbon. Keep the
          complete performance strip off phones, including landscape where
          Android reports a desktop-sized CSS viewport. */}
      {!isPhone() && <div className="hidden sm:flex w-full px-3 sm:px-6 py-1.5 bg-white/80 dark:bg-zinc-950/60 backdrop-blur-md border-b border-zinc-200/70 dark:border-zinc-800/60 flex-wrap items-center gap-x-1.5 gap-y-1 sm:gap-x-2.5 font-mono text-[10px] sm:text-[11px] select-none shrink-0 z-10 transition-all duration-300">
        <div className="contents">
          {/* Real Client Active Device (Mobile / Tablet / Laptop) */}
          <div className="flex items-center gap-1.5 px-2 py-0.5 rounded-lg bg-indigo-500/10 border border-indigo-500/25 text-indigo-700 dark:text-indigo-300 font-bold" title={`Browser-reported client hint: ${reportedDevice} (${reportedOs}). Browser hints can be unavailable or spoofed.`}>
            {clientDevice?.isMobile ? <Smartphone className="w-3 h-3 text-indigo-500 shrink-0" /> : <Laptop className="w-3 h-3 text-indigo-500 shrink-0" />}
            <span className="truncate max-w-[100px] sm:max-w-[150px]">{reportedDevice}</span>
            <span className="text-[9px] px-1 rounded bg-indigo-500/20 text-indigo-600 dark:text-indigo-400 font-black truncate max-w-[110px]">{reportedOs}</span>
          </div>

          {/* Source-labelled host or container CPU */}
          <div className="flex items-center gap-1.5 px-2 py-0.5 rounded-lg bg-orange-500/10 border border-orange-500/20 text-orange-700 dark:text-orange-300 font-bold" title={`${hasHostTelemetry ? 'Service host bridge' : 'Local runtime'} CPU: ${telemetry?.cpu_name || 'Unavailable'}. This is not claimed as the browser device CPU.`}>
            <Cpu className="w-3 h-3 text-orange-500 shrink-0" />
            <span className="truncate max-w-[130px] sm:max-w-[190px]">{telemetry?.cpu_name ? `Host: ${telemetry.cpu_name.replace(/with Radeon Graphics|Processor|\(R\)|\(TM\)/gi, '').trim()}` : 'Host CPU unavailable'}</span>
            <span className="text-orange-600 dark:text-orange-400 font-black">{telemetry?.cpu_usage !== undefined ? `${safeToFixed(telemetry.cpu_usage, 0) || "0"}%` : '--'}</span>
          </div>

          {/* AI Server Host Dedicated GPU (Shown ONLY if physical GPU exists) */}
          {Boolean(telemetry?.gpu_available && telemetry?.gpu_name && !/host cpu|unified ram|none|n\/a|no gpu|microsoft basic/i.test(telemetry.gpu_name)) && (
            <div className="flex items-center gap-1.5 px-2 py-0.5 rounded-lg bg-purple-500/10 border border-purple-500/20 text-purple-700 dark:text-purple-300 font-bold" title={`Service host GPU: ${telemetry?.gpu_name || 'GPU'}. This is not claimed as the browser device GPU.`}>
              <Zap className="w-3 h-3 text-purple-500 shrink-0" />
              <span className="truncate max-w-[90px] sm:max-w-[130px]">{telemetry?.gpu_name ? telemetry.gpu_name.replace(/NVIDIA GeForce|AMD Radeon|\(TM\)/gi, '').trim() : 'GPU'}</span>
              <span className="text-purple-600 dark:text-purple-400 font-black">{telemetry?.gpu_usage !== undefined ? `${safeToFixed(telemetry.gpu_usage, 0) || "0"}%` : '--'}</span>
            </div>
          )}

          {/* Source-labelled host or container RAM */}
          <div className="flex items-center gap-1.5 px-2 py-0.5 rounded-lg bg-cyan-500/10 border border-cyan-500/20 text-cyan-700 dark:text-cyan-300 font-bold">
            <LayoutDashboard className="w-3 h-3 text-cyan-500 shrink-0" />
            <span>{hasHostTelemetry ? 'Host RAM' : 'System RAM'}</span>
            <span className="text-cyan-600 dark:text-cyan-400 font-black">
              {telemetry?.memory_used_gb && telemetry?.memory_total_gb ? `${safeToFixed(telemetry.memory_used_gb, 1) || "0"}/${safeToFixed(telemetry.memory_total_gb, 1) || "0"}GB` : (Number.isFinite(telemetry?.memory_usage) ? `${safeToFixed(telemetry.memory_usage, 0) || "0"}%` : 'Unavailable')}
            </span>
          </div>
        </div>

        {/* Inference Speed & Response Time */}
        <div className="contents">
          {/* Token / sec */}
          <div className="flex items-center gap-1.5 px-2.5 py-0.5 rounded-lg bg-emerald-500/10 border border-emerald-500/25 text-emerald-700 dark:text-emerald-300 font-bold shadow-xs">
            <Gauge className="w-3 h-3 text-emerald-500 shrink-0" />
            <span className="hidden sm:inline">Speed:</span>
            <span className="text-emerald-600 dark:text-emerald-400 font-black">
              {telemetry?.tokens_per_sec > 0 ? `${safeToFixed(telemetry.tokens_per_sec, 1) || "0"} tok/s` : '—'}
            </span>
          </div>

          {/* Response Latency */}
          <div className="flex items-center gap-1.5 px-2.5 py-0.5 rounded-lg bg-indigo-500/10 border border-indigo-500/25 text-indigo-700 dark:text-indigo-300 font-bold">
            <Timer className="w-3 h-3 text-indigo-500 shrink-0" />
            <span className="hidden sm:inline">Latency:</span>
            <span className="text-indigo-600 dark:text-indigo-400 font-black">
              {telemetry?.response_time_ms ? `${safeToFixed(telemetry.response_time_ms / 1000, 2) || "0"}s` : 'Unavailable'}
            </span>
          </div>
        </div>
      </div>}

      {/* Model Downloading Banner  shown when AI model is still being pulled */}
      {!modelStatus.ready && (noBackend() || modelStatus.downloading) && (
        <div className="shrink-0 z-20 relative border-b border-amber-300/80 dark:border-amber-800/60 bg-amber-50/95 dark:bg-amber-950/45">
          <div className="flex flex-wrap items-center gap-2 px-3 sm:px-5 py-2">
            <div className="shrink-0 relative flex items-center justify-center w-5 h-5" aria-hidden="true">
              {modelStatus.downloading ? (
                <span className="w-5 h-5 rounded-full border-2 border-amber-500 border-t-transparent animate-spin" />
              ) : (
                <span className="w-2.5 h-2.5 rounded-full bg-amber-500 shadow-[0_0_10px_rgba(245,158,11,.65)]" />
              )}
            </div>
            <div className="flex-1 min-w-[180px]">
              <p className="text-[11px] sm:text-xs font-black text-amber-900 dark:text-amber-200 leading-snug break-words">
                {modelStatus.downloading ? modelStatus.status_msg : 'AI model setup needed'}
              </p>
              {isModelNoticeExpanded && !modelStatus.downloading && (
                <p className="text-[10px] sm:text-[11px] text-amber-800/80 dark:text-amber-300/75 font-semibold mt-0.5 leading-relaxed">
                  {modelStatus.status_msg || 'No installed local model or verified cloud provider is connected.'}
                </p>
              )}
            </div>
            {!modelStatus.downloading && (
              <button type="button" onClick={onOpenModelHub} className="shrink-0 min-h-0! px-2.5 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-500 text-white text-[10px] font-black uppercase tracking-wide cursor-pointer">
                Choose model
              </button>
            )}
            <button type="button" onClick={() => setIsModelNoticeExpanded((value) => !value)} className="shrink-0 min-h-0! min-w-0! px-2 py-1.5 rounded-lg text-[10px] font-bold text-amber-800 dark:text-amber-300 hover:bg-amber-200/60 dark:hover:bg-amber-900/40 cursor-pointer" aria-expanded={isModelNoticeExpanded}>
              {isModelNoticeExpanded ? 'Less' : 'Details'}
            </button>
          </div>
          {modelStatus.downloading && modelStatus.progress_pct > 0 && (
            <div className="h-1 bg-amber-200/70 dark:bg-amber-950/50 overflow-hidden"><div className="h-full bg-amber-500 transition-all duration-500" style={{ width: `${modelStatus.progress_pct}%` }} /></div>
          )}
        </div>
      )}

      {/* The picker, on the phone.
          Both halves of the choice in one place: which provider, and which of
          its models. Only providers with a key are listed - offering one that
          fails the moment it is picked is not offering it. */}
      {modelSheetOpen && (
        <div className="fixed inset-0 z-[130] flex items-end sm:items-center justify-center bg-black/60 backdrop-blur-sm"
             onClick={() => setModelSheetOpen(false)}>
          <div className="w-full sm:max-w-lg h-[80dvh] flex flex-col rounded-t-3xl sm:rounded-3xl bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 overflow-hidden"
               onClick={(e) => e.stopPropagation()}>

            <div className="flex items-center gap-3 px-4 py-3 border-b border-zinc-200 dark:border-zinc-800 shrink-0">
              <Boxes className="w-5 h-5 text-indigo-500" />
              <div className="min-w-0 flex-1">
                <p className="text-sm font-black text-zinc-900 dark:text-white">Where answers come from</p>
                <p className="text-xs text-zinc-600 dark:text-zinc-400">{providerLabel(deviceChoice.provider)}</p>
                {deviceChoice.model && <p className="break-all text-xs font-semibold">{deviceChoice.model}</p>}
              </div>
              <button type="button" aria-label="Close model picker" onClick={() => setModelSheetOpen(false)}
                      className="p-2 rounded-xl text-zinc-600 dark:text-zinc-400 hover:bg-zinc-100 dark:hover:bg-zinc-900">
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto">
              {(() => {
                const keys = standalone.loadKeys();
                // The phone's own models need no key - offered whenever this is the app.
                const withKeys = standalone.PROVIDERS.filter((p) => keys[p.id] || (p.noKey && isNativeApp()));
                if (!withKeys.length) {
                  return (
                    <p className="px-4 py-6 text-xs text-zinc-600 dark:text-zinc-400 leading-relaxed">
                      No provider has a key yet. Settings → AI Provider, paste one, and
                      it appears here. Gemini, Groq, OpenRouter and Cohere all have a
                      free tier.
                    </p>
                  );
                }
                const current = standalone.PROVIDERS.find((p) => p.id === deviceChoice.provider);
                const mixed = current?.free_models === 'some';
                const shown = sheetModels.filter((m) => (!mixed || !sheetFreeOnly) ? true : m.free);
                return (
                  <>
                    <p className="px-4 pt-3 pb-1 text-[10px] font-black uppercase tracking-widest text-zinc-600 dark:text-zinc-400">Provider</p>
                    {withKeys.map((p) => (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() => {
                          standalone.setProvider(p.id);
                          // Restore only this provider's remembered model.
                          refreshDeviceChoice();
                          setSheetFreeOnly(true);
                          loadSheetModels(p.id);
                        }}
                        className={`w-full flex items-center gap-2 px-4 py-2.5 text-left text-sm font-bold ${
                          p.id === deviceChoice.provider
                            ? 'bg-indigo-500/10 text-indigo-600 dark:text-indigo-300'
                            : 'text-zinc-700 dark:text-zinc-300 active:bg-zinc-100 dark:active:bg-zinc-900'}`}
                      >
                        <span className="flex-1 truncate">{p.label}</span>
                        {p.free && <span className="text-[10px] font-black text-emerald-500">{p.id === 'cohere' ? 'TRIAL / PAID' : 'FREE TIER'}</span>}
                        {p.id === deviceChoice.provider && <Check className="w-4 h-4" />}
                      </button>
                    ))}

                    <div className="flex items-center gap-2 px-4 pt-4 pb-1">
                      <p className="flex-1 text-[10px] font-black uppercase tracking-widest text-zinc-600 dark:text-zinc-400">Model</p>
                      {/* Only where the catalogue actually mixes the two.
                          Elsewhere the host never marks a model free, so this
                          switch would empty the list. */}
                      {mixed && (
                        <div className="flex gap-1">
                          <button type="button" onClick={() => setSheetFreeOnly(true)}
                                  className={`px-2 py-1 rounded-lg text-[10px] font-black ${sheetFreeOnly ? 'bg-emerald-500/15 text-emerald-500' : 'text-zinc-400'}`}>FREE</button>
                          <button type="button" onClick={() => setSheetFreeOnly(false)}
                                  className={`px-2 py-1 rounded-lg text-[10px] font-black ${!sheetFreeOnly ? 'bg-indigo-500/15 text-indigo-500' : 'text-zinc-400'}`}>ALL</button>
                        </div>
                      )}
                    </div>

                    {current?.free_models === 'all' && (
                      <p className="px-4 pb-2 text-[11px] text-emerald-600 dark:text-emerald-400 font-bold">
                        {current.id === 'phone'
                          ? 'These run on this phone: free, offline, no key.'
                          : <>Everything here is on {current.label}&rsquo;s free tier.</>}
                      </p>
                    )}
                    {current?.free_models === 'none' && (
                      <p className="px-4 pb-2 text-[11px] text-amber-600 dark:text-amber-400 font-bold">
                        {current.label} bills every one of these.
                      </p>
                    )}
                    {current?.id === 'cohere' && <p className="px-4 pb-2 text-[11px] text-zinc-600 dark:text-zinc-400">Trial limits or production API billing depend on your Cohere key.</p>}

                    {sheetBusy && <p className="px-4 py-3 text-xs text-zinc-600 dark:text-zinc-400">Asking {providerLabel(deviceChoice.provider)} what your key can run…</p>}
                    {!sheetBusy && sheetError && <p className="px-4 py-3 text-xs text-rose-500">{sheetError}</p>}
                    {!sheetBusy && !sheetError && shown.length === 0 && (
                      <p className="px-4 py-3 text-xs text-zinc-600 dark:text-zinc-400">Nothing to show.</p>
                    )}

                    {!sheetBusy && shown.slice(0, 200).map((m) => (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() => {
                          standalone.setModel(m.id);
                          refreshDeviceChoice();
                          setModelSheetOpen(false);
                        }}
                        className={`w-full flex items-center gap-2 px-4 py-2.5 text-left text-xs font-mono font-bold ${
                          m.id === deviceChoice.model
                            ? 'bg-indigo-500/10 text-indigo-600 dark:text-indigo-300'
                            : 'text-zinc-700 dark:text-zinc-300 active:bg-zinc-100 dark:active:bg-zinc-900'}`}
                      >
                        <span className="flex-1 break-all">{m.id}</span>
                        {m.free && <span className="shrink-0 text-[10px] font-black text-emerald-500">FREE</span>}
                        {m.id === deviceChoice.model && <Check className="w-4 h-4 shrink-0" />}
                      </button>
                    ))}
                  </>
                );
              })()}
            </div>
          </div>
        </div>
      )}

      {/* Messages Scroll Panel */}
      <div
        ref={chatContainerRef}
        onScroll={handleScroll}
        className="chat-scroll flex-1 overflow-y-auto overflow-x-hidden px-3 sm:px-6 md:px-8 py-4 sm:py-8 space-y-4 sm:space-y-6 relative z-10"
      >
        {messages.length === 0 ? (
          <ChatWelcome
            code={activeSection === 'code'}
            workspace={workspaceStatus?.open ? String(workspaceStatus.root).split(/[\\/]/).filter(Boolean).pop() : ''}
            onPrompt={(prompt) => { setInput(prompt); composerRef.current?.focus(); }}
            onResearch={() => { enableWebSearch(true); composerRef.current?.focus(); }}
            onNavigate={onNavigate}
            onConnect={() => setChatAppsOpen(true)}
          />
        ) : (
          <>
{messages.map((msg) => (
                <MessageRow
                  key={msg.id}
                  msg={msg}
                  onRefClick={rowHandlers.onRefClick}
                  onEdit={rowHandlers.onEdit}
                  onDelete={rowHandlers.onDelete}
                  onTryAnotherModel={rowHandlers.onTryAnotherModel}
                  isSpeakingAudio={isSpeakingAudio}
                  stopSpeaking={rowHandlers.stopSpeaking}
                  speakText={rowHandlers.speakText}
                  onConfirmDesktopAction={rowHandlers.onConfirmDesktopAction}
                  onCancelDesktopAction={rowHandlers.onCancelDesktopAction}
                  audioEnabled={audioEnabled}
                  autoSpeakEnabled={autoSpeakEnabled}
                  selectedLanguage={selectedLanguage}
                />
              ))}
          </>
        )}
        <div ref={messagesEndRef} />
      </div>

      {/* Direct uploading status overlay */}
      {directUploading && (
        <div className="mx-6 mb-2 p-4 bg-indigo-500/10 border border-indigo-500/20 dark:border-indigo-500/25 text-indigo-700 dark:text-indigo-400 text-xs rounded-2xl flex items-center gap-3 animate-pulse text-left font-bold shadow-md">
          <Upload className="w-5 h-5 animate-bounce shrink-0" />
          <span>{directUploadMessage}</span>
        </div>
      )}

      {/* Floating Scroll Bottom Button */}
      {showScrollBtn && (
        // Centred, not at the right: there it sat on the avatar of the
        // latest (right-aligned) message, which on a phone held sideways
        // hid it completely.
        <button
          type="button"
          aria-label="Scroll to the latest message"
          onClick={scrollToBottom}
          className="absolute left-1/2 -translate-x-1/2 bottom-24 sm:bottom-28 p-2.5 bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 hover:border-zinc-300 dark:hover:border-zinc-700 text-zinc-650 dark:text-zinc-300 rounded-full shadow-2xl transition-all cursor-pointer animate-bounce z-20"
        >
          <ArrowDown className="w-4 h-4 sm:w-4.5 sm:h-4.5" />
        </button>
      )}

      {/* Uploaded Files Chips (Gemini style) */}
      {uploadedFiles.length > 0 && (
        <div className="max-w-4xl mx-auto px-3 sm:px-6 py-2 select-none animate-in fade-in slide-in-from-bottom-1 duration-200 text-left relative z-20">
          <div className="flex items-center justify-between mb-1.5 px-1">
            <span className="text-[10px] sm:text-[11px] font-black uppercase tracking-wider text-zinc-600 dark:text-zinc-400 flex items-center gap-1.5">
              <FileText className="w-3.5 h-3.5 text-indigo-500" />
              📎 Active Session Files ({uploadedFiles.length})
            </span>
            <button
              type="button"
              onClick={async () => {
                if (!window.confirm("Remove all active files from this chat session?")) return;
                for (const f of uploadedFiles) {
                  await handleDeleteUploadedFile(f.id);
                }
              }}
              className="text-[10px] font-bold text-rose-500 hover:text-rose-600 dark:text-rose-400 hover:underline cursor-pointer"
            >
              Clear All
            </button>
          </div>
          <div className="flex flex-wrap gap-1.5 sm:gap-2 max-h-28 sm:max-h-36 overflow-y-auto pr-1">
            {uploadedFiles.map((f) => (
              <div
                key={f.id}
                onClick={() => handleOpenDocPreview(f)}
                title={`Click to preview ${f.name}`}
                className="flex items-center gap-1.5 sm:gap-2 px-2.5 sm:px-3 py-1 bg-indigo-50 dark:bg-indigo-500/15 border border-indigo-200/60 dark:border-indigo-500/35 rounded-full text-[11px] sm:text-xs font-bold text-zinc-800 dark:text-zinc-200 hover:border-indigo-500/60 hover:bg-indigo-100 dark:hover:bg-indigo-500/25 transition-all shadow-sm cursor-pointer group"
              >
                <FileText className="w-3 h-3 sm:w-3.5 sm:h-3.5 text-indigo-600 dark:text-indigo-400 shrink-0 group-hover:scale-110 transition-transform" />
                <span className="max-w-[130px] sm:max-w-[200px] truncate">{f.name}</span>
                <span className="text-[8px] sm:text-[9px] font-extrabold uppercase px-1.5 py-0.2 bg-indigo-500/20 text-indigo-500 dark:text-indigo-300 rounded-md">Preview</span>
                <button
                  type="button"
                  onClick={(e) => { e.stopPropagation(); handleDeleteUploadedFile(f.id); }}
                  className="p-0.5 hover:bg-rose-100 dark:hover:bg-rose-500/20 rounded-full text-zinc-600 dark:text-zinc-400 hover:text-rose-600 transition-colors cursor-pointer shrink-0"
                  title="Remove file"
                >
                  <X className="w-3 h-3" />
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Input Box Console — Responsive: Clean 2-tier toolbar on Mobile (<640px) | Single unified capsule on Desktop (≥640px) */}
      <div className="px-2 sm:px-5 pb-3 sm:pb-5 pt-1 bg-transparent shrink-0 relative z-10 w-full max-w-full">
        <div className="composer-workspace-context mx-auto mb-2 flex flex-wrap max-w-4xl items-center gap-1.5">
          <span className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-zinc-700/80 bg-zinc-900/90 px-2.5 text-[11px] font-semibold text-zinc-300">
          <Laptop className="h-3.5 w-3.5 text-indigo-400" /> Local
          </span>
          {/* The folder picker lives once, in the sidebar's Active Project
              ("Choose folder repeat ho raha hai", owner 2026-11-24). */}
          {/* Where SMARAN Code's files are, opened in File Explorer. Without it
              there was no way to find them ("it makes nothing in Explorer"). */}
          {activeSection === 'code' && (
            <button type="button" title="Show this folder in File Explorer"
              onClick={() => fetchWithAuth(`${API_BASE}/api/workspace/reveal`, { method: 'POST' }).catch(() => {})}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-zinc-700/80 bg-zinc-900/90 px-2.5 text-[11px] font-semibold text-zinc-300 transition hover:border-indigo-500/60 hover:bg-zinc-800">
              <ExternalLink className="h-3.5 w-3.5 text-indigo-400" /> Show files
            </button>
          )}
          {activeSection === 'code' && (
            <button
              type="button"
              onClick={() => setIsCodeBrowserOpen((v) => !v)}
              title="Open In-Built Browser to view, operate, test & verify apps directly inside SMARAN Code"
              className={`inline-flex h-8 items-center gap-1.5 rounded-lg border px-2.5 text-[11px] font-semibold transition cursor-pointer ${
                isCodeBrowserOpen
                  ? 'border-cyan-500/70 bg-cyan-950/60 text-cyan-200'
                  : 'border-zinc-700/80 bg-zinc-900/90 text-zinc-300 hover:border-cyan-500/60 hover:bg-zinc-800'
              }`}
            >
              <Globe className="h-3.5 w-3.5 text-cyan-400" /> In-Built Browser
            </button>
          )}
          {workspaceStatus?.git?.branch && (
            <span title={`Git branch: ${workspaceStatus.git.branch}`} className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-zinc-700/80 bg-zinc-900/90 px-2.5 text-[11px] font-semibold text-zinc-300">
              <GitBranch className="h-3.5 w-3.5 text-emerald-400" /> {workspaceStatus.git.branch}
            </span>
          )}
        </div>
        {deviceNotice && !voiceNotice && (
          <div
            role="status"
            className="device-notice relative z-30 max-w-4xl mx-auto mb-1.5 flex items-center gap-2 rounded-xl border border-indigo-400/40 bg-indigo-50 dark:bg-indigo-950/40 px-3 py-2 text-[12px] leading-relaxed text-indigo-900 dark:text-indigo-100"
          >
            <span className="flex-1">{deviceNotice}</span>
          </div>
        )}
        {voiceNotice && (
          <div
            role="alert"
            className="relative z-30 max-w-4xl mx-auto mb-1.5 flex items-start gap-2 rounded-xl border border-amber-500/50 bg-amber-50 dark:bg-amber-950/50 px-3 py-2 text-[11px] leading-relaxed text-amber-900 dark:text-amber-100"
          >
            <span className="flex-1">{voiceNotice}</span>
            <button
              type="button"
              onClick={() => setVoiceNotice('')}
              className="shrink-0 font-bold underline"
            >
              Dismiss
            </button>
          </div>
        )}
        {activeCustomAgent?.name && (
          <div className="max-w-4xl mx-auto mb-1.5 flex items-center justify-between gap-2 rounded-xl border border-indigo-500/35 bg-indigo-500/10 px-3 py-1.5 text-xs text-indigo-700 dark:text-indigo-200">
            <span className="truncate font-bold">
              Active Custom Agent: <strong>{activeCustomAgent.name}</strong>
            </span>
            <button
              type="button"
              onClick={() => {
                try { localStorage.removeItem('sm_active_custom_agent'); } catch {}
                setActiveCustomAgent(null);
              }}
              className="shrink-0 rounded-lg border border-indigo-500/30 px-2 py-0.5 text-[11px] font-black hover:bg-indigo-500/20 cursor-pointer"
            >
              Clear ×
            </button>
          </div>
        )}
        <AttachedMentionsBar mentions={attachedMentions} onRemove={removeAttachedMention} />
        <form data-testid="chat-composer" ref={composerShellRef} onSubmit={handleSend} className="composer-shell max-w-4xl mx-auto flex flex-col sm:flex-row sm:items-center gap-1.5 sm:gap-2 bg-white/98 dark:bg-[#16171a]/96 border border-zinc-200/90 dark:border-white/[0.11] rounded-[24px] px-3 sm:px-4 pt-2.5 pb-2 shadow-[0_14px_34px_-16px_rgba(0,0,0,0.6)] focus-within:border-zinc-400 dark:focus-within:border-zinc-600 focus-within:ring-1 focus-within:ring-indigo-500/25 transition-all w-full overflow-hidden">
          {/* Hidden file inputs */}
          <input
            type="file"
            ref={fileInputRef}
            onChange={handleDirectFileUpload}
            accept=".pdf,.csv,.tsv,.xlsx,.xls,.docx,.doc,.pptx,.ppt,.txt,.md,.markdown,.xml,.rst,.adoc,.rtf,.ipynb,.py,.js,.jsx,.ts,.tsx,.c,.cpp,.cc,.cxx,.h,.hpp,.cs,.java,.kt,.kts,.go,.rs,.php,.rb,.swift,.m,.mm,.sh,.bash,.zsh,.bat,.cmd,.ps1,.sql,.r,.scala,.dart,.lua,.pl,.json,.jsonc,.json5,.yaml,.yml,.toml,.ini,.env,.conf,.config,.properties,.log,.html,.htm,.css,.scss,.sass,.less,.vue,.svelte,.mp3,.wav,.m4a,.ogg,.flac,.mp4,.avi,.mkv,.webm,.mov,.flv,.png,.jpg,.jpeg,.webp,.bmp,.tiff,.gif,.svg"
            multiple
            className="hidden"
          />
          <input
            type="file"
            ref={folderInputRef}
            onChange={handleFolderUpload}
            webkitdirectory=""
            directory=""
            multiple
            className="hidden"
          />

          {/* Desktop Row 2 Left (sm+) — + button, Model Selector Pill, & subtle active state pills */}
          {(() => {
            const parsedModel = parseCloudModel(selectedModel);
            const pillRole = noBackend()
              ? providerLabel(deviceChoice.provider)
              : codeTeam
                ? 'Orchestrator'
                : parsedModel
                  ? (PROVIDER_LABEL[parsedModel.provider] || parsedModel.provider)
                  : (!selectedModel || selectedModel === 'auto')
                    ? 'Orchestrator'
                    : 'Local';
            const pillDetail = noBackend()
              ? (deviceChoice.model || 'Select model')
              : codeTeam
                ? 'Team'
                : parsedModel
                  ? parsedModel.model
                  : (!selectedModel || selectedModel === 'auto')
                    ? (lastUsedModel || 'Auto Router')
                    : selectedModel;
            const openPlusAt = (target) => {
              const r = target.getBoundingClientRect();
              setPaletteState(null);
              setModelMenuOpen(false);
              setShieldMenuOpen(false);
              setPlusMenuAt({ left: r.left, bottom: window.innerHeight - r.top + 8 });
              setPlusMenuOpen((v) => !v);
            };
            const openModelMenuAt = (target) => {
              if (noBackend()) {
                openModelSheet();
                return;
              }
              const r = target.getBoundingClientRect();
              setPaletteState(null);
              setPlusMenuOpen(false);
              setShieldMenuOpen(false);
              setModelMenuAt({ left: r.left, bottom: window.innerHeight - r.top + 8 });
              setModelMenuOpen((v) => !v);
            };
            const openShieldAt = (target) => {
              const r = target.getBoundingClientRect();
              setPaletteState(null);
              setPlusMenuOpen(false);
              setModelMenuOpen(false);
              setShieldMenuAt({ left: r.left, bottom: window.innerHeight - r.top + 8 });
              setShieldMenuOpen((v) => !v);
            };

            return (
              <>
                <div className="composer-desktop-left hidden sm:flex items-center gap-1.5 min-w-0">
                  <button
                    type="button"
                    data-testid="composer-plus-btn"
                    aria-expanded={plusMenuOpen}
                    onClick={(e) => openPlusAt(e.currentTarget)}
                    className={`sm-circle-btn h-8 w-8 rounded-full flex items-center justify-center transition-all cursor-pointer shrink-0 ${
                      plusMenuOpen
                        ? 'bg-zinc-200 dark:bg-white/[0.14] text-zinc-900 dark:text-white rotate-45'
                        : 'text-zinc-600 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-white/[0.08]'
                    }`}
                    title="Mentions (@), Actions (/), attach files, Web, RAG, Team & Apps"
                    aria-label="Open mentions, actions and tools menu"
                  >
                    <Plus className="w-4 h-4" />
                  </button>

                  <button
                    type="button"
                    data-testid="composer-model-pill"
                    aria-expanded={modelMenuOpen}
                    onClick={(e) => openModelMenuAt(e.currentTarget)}
                    className="h-8 max-w-[260px] rounded-full border border-zinc-200 dark:border-white/[0.11] bg-zinc-100/90 dark:bg-white/[0.05] hover:bg-zinc-200/80 dark:hover:bg-white/[0.09] px-3 flex items-center gap-1.5 text-[12.5px] transition-colors cursor-pointer shrink-0"
                    title={`${pillRole} · ${pillDetail} — click to switch model`}
                  >
                    <span className="font-bold text-zinc-900 dark:text-zinc-100 shrink-0">{pillRole}</span>
                    <span className="truncate font-medium text-zinc-500 dark:text-zinc-400">{pillDetail}</span>
                    <ChevronDown className="w-3.5 h-3.5 text-zinc-500 dark:text-zinc-400 shrink-0" />
                  </button>

                  {isWebSearchEnabled && (
                    <button
                      type="button"
                      onClick={() => enableWebSearch(false)}
                      className="h-6 rounded-full border border-blue-500/30 bg-blue-500/10 px-2 flex items-center gap-1 text-[11px] font-bold text-blue-600 dark:text-blue-400 hover:bg-blue-500/20 cursor-pointer shrink-0"
                      title="Live Web Search ON (click to turn off)"
                    >
                      <Globe className="w-3 h-3" /> Web
                    </button>
                  )}
                  {isRagEnabled && (
                    <button
                      type="button"
                      onClick={() => enableRag(false)}
                      className="h-6 rounded-full border border-purple-500/30 bg-purple-500/10 px-2 flex items-center gap-1 text-[11px] font-bold text-purple-600 dark:text-purple-400 hover:bg-purple-500/20 cursor-pointer shrink-0"
                      title="RAG Document Grounding ON (click to turn off)"
                    >
                      <Brain className="w-3 h-3" /> Files
                    </button>
                  )}
                  {codeTeam && activeSection === 'code' && (
                    <button
                      type="button"
                      onClick={() => setCodeTeam((on) => { try { localStorage.setItem('sm_code_team', on ? '0' : '1'); } catch {} return !on; })}
                      className="h-6 rounded-full border border-cyan-500/35 bg-cyan-500/12 px-2 flex items-center gap-1 text-[11px] font-bold text-cyan-600 dark:text-cyan-300 hover:bg-cyan-500/20 cursor-pointer shrink-0"
                      title="Multi-Agent Team ON (click to switch to single agent)"
                    >
                      <Users className="w-3 h-3" /> Team
                    </button>
                  )}
                  {selectedLanguage !== 'en' && (
                    <button
                      type="button"
                      onClick={(e) => openPlusAt(e.currentTarget)}
                      className="h-6 rounded-full border border-zinc-300 dark:border-zinc-700 bg-zinc-100 dark:bg-zinc-800 px-2 text-[11px] font-bold text-zinc-700 dark:text-zinc-300 cursor-pointer shrink-0"
                      title="Change response language"
                    >
                      {LANGUAGES.find((l) => l.code === selectedLanguage)?.flag} {selectedLanguage.toUpperCase()}
                    </button>
                  )}
                  {Boolean((input || '').trim()) && (
                    <button
                      type="button"
                      onClick={enhancePrompt}
                      disabled={enhancing}
                      className="sm-circle-btn h-7 w-7 rounded-full flex items-center justify-center text-fuchsia-500 dark:text-fuchsia-400 hover:bg-fuchsia-500/12 transition-colors cursor-pointer disabled:opacity-40 shrink-0"
                      title="Enhance prompt"
                      aria-label="Enhance prompt"
                    >
                      {enhancing ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <Wand2 className="w-3.5 h-3.5" />}
                    </button>
                  )}
                </div>

                {/* Desktop Row 2 Right (sm+) — Local Permissions (Code only), Mic, Voice Waveform Circle, Circular Blue Send / Stop */}
                <div className="composer-desktop-right hidden sm:flex items-center gap-1.5 shrink-0">
                  {activeSection === 'code' && (
                    <button
                      type="button"
                      data-testid="composer-shield-btn"
                      aria-expanded={shieldMenuOpen}
                      onClick={(e) => openShieldAt(e.currentTarget)}
                      className={`h-8 rounded-full border px-2.5 flex items-center gap-1.5 text-xs font-medium transition-colors cursor-pointer ${
                        shieldMenuOpen
                          ? 'bg-zinc-200 dark:bg-white/[0.14] border-zinc-300 dark:border-white/20 text-zinc-900 dark:text-white'
                          : approvalMode === 'off'
                            ? 'bg-amber-500/10 border-amber-500/30 text-amber-300 hover:bg-amber-500/15'
                            : 'bg-zinc-100/90 dark:bg-white/[0.06] border-zinc-200 dark:border-white/[0.11] text-zinc-700 dark:text-zinc-200 hover:bg-zinc-200/80 dark:hover:bg-white/[0.1]'
                      }`}
                      title={`Local Permissions: ${{ manual: 'Request Review', default: 'Default', smart: 'Auto', off: 'Turbo' }[approvalMode] || 'Auto'} · ${codeAutonomy === 'factory' ? 'Factory 120' : 'Standard'}`}
                      aria-label="Local permissions policy"
                    >
                      <Shield className="w-3.5 h-3.5 shrink-0" />
                      <span>{{ manual: 'Review', default: 'Default', smart: 'Auto', off: 'Turbo' }[approvalMode] || 'Auto'}</span>
                      <ChevronDown className="w-3 h-3 opacity-70 shrink-0" />
                    </button>
                  )}

                  <button
                    type="button"
                    data-testid="composer-mic-btn"
                    onClick={() => window.dispatchEvent(new CustomEvent('smaran:toggle-dictation'))}
                    className={`sm-circle-btn h-8 w-8 rounded-full flex items-center justify-center transition-all cursor-pointer ${
                      isDictating
                        ? 'bg-rose-500/20 text-rose-500 animate-pulse'
                        : 'text-zinc-600 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-white/[0.08]'
                    }`}
                    title={isDictating ? 'Stop dictating' : 'Dictate — speak and it types for you'}
                    aria-label={isDictating ? 'Stop dictating' : 'Dictate'}
                  >
                    <Mic className="w-4 h-4" />
                  </button>

                  <button
                    type="button"
                    data-testid="composer-voice-btn"
                    onClick={openVoiceMode}
                    className="sm-circle-btn relative h-8 w-8 rounded-full bg-zinc-900 dark:bg-white text-white dark:text-zinc-950 flex items-center justify-center shadow-sm hover:scale-105 active:scale-95 transition-all cursor-pointer shrink-0"
                    title={import.meta.env.VITE_STORE_BUILD === '1' ? 'Speak — SMARAN.AI voice (hands-free)' : 'Speak — SMARAN.AI Jarvis (hands-free voice)'}
                    aria-label="Open hands-free voice conversation"
                  >
                    <AudioLines className="w-4 h-4" />
                    <Sparkles className="w-2.5 h-2.5 absolute top-1 right-1 text-amber-400 dark:text-indigo-600" />
                  </button>

                  {streaming ? (
                    <button
                      type="button"
                      data-testid="composer-stop-btn"
                      onClick={handleStopGeneration}
                      className="sm-circle-btn h-8 w-8 rounded-full bg-zinc-200 dark:bg-zinc-800 border border-zinc-300 dark:border-zinc-700 hover:bg-zinc-300 dark:hover:bg-zinc-700 flex items-center justify-center transition-all cursor-pointer shrink-0"
                      title="Stop generating"
                      aria-label="Stop response"
                    >
                      <Square className="w-3 h-3 fill-rose-500 text-rose-500" />
                    </button>
                  ) : (
                    <button
                      type="submit"
                      data-testid="composer-send-btn"
                      onClick={(e) => { e.preventDefault(); handleSend(e); }}
                      disabled={(!input.trim() && !attachedMentions.length) || directUploading}
                      className="sm-circle-btn h-8 w-8 rounded-full flex items-center justify-center bg-[#3b82f6] hover:bg-[#2563eb] text-white disabled:bg-zinc-200 dark:disabled:bg-zinc-800 disabled:text-zinc-400 dark:disabled:text-zinc-600 shadow-sm hover:scale-105 active:scale-95 transition-all cursor-pointer disabled:hover:scale-100 disabled:shadow-none shrink-0"
                      title="Send Message"
                      aria-label="Send Message"
                    >
                      <ArrowRight className="w-4 h-4" />
                    </button>
                  )}
                </div>

                {/* Compact / Mobile Row 2 (<= 820px workspace or phone) — Single-row Antigravity bottom bar */}
                <div className="composer-compact-tools sm:hidden flex flex-nowrap items-center justify-between gap-1 w-full">
                  <div className="flex items-center gap-1 min-w-0 flex-1">
                    <button
                      type="button"
                      data-testid="composer-mobile-plus-btn"
                      onClick={() => {
                        setPaletteState(null);
                        setPlusMenuOpen(false);
                        setModelMenuOpen(false);
                        setShieldMenuOpen(false);
                        setMobileToolsOpen((open) => !open);
                      }}
                      className={`composer-compact-more sm:hidden sm-circle-btn h-8 w-8 rounded-full shrink-0 flex items-center justify-center transition-all cursor-pointer ${
                        mobileToolsOpen
                          ? 'bg-zinc-200 dark:bg-white/[0.14] text-zinc-900 dark:text-white rotate-45'
                          : 'text-zinc-700 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-white/[0.08]'
                      }`}
                      title="Mentions, actions, attach, voice, web search & language"
                      aria-label="More"
                      aria-expanded={mobileToolsOpen}
                    >
                      <Plus className="w-4 h-4" />
                    </button>

                    <button
                      type="button"
                      onClick={(e) => openModelMenuAt(e.currentTarget)}
                      className="h-8 max-w-[112px] rounded-full border border-zinc-200 dark:border-white/[0.11] bg-zinc-100/90 dark:bg-white/[0.05] px-2 flex items-center gap-1 text-[11px] whitespace-nowrap transition-colors cursor-pointer min-w-0"
                      title={`${pillRole} · ${pillDetail}`}
                    >
                      <span className="font-bold text-zinc-900 dark:text-zinc-100 truncate">{pillRole}</span>
                      <ChevronDown className="w-3 h-3 text-zinc-500 shrink-0" />
                    </button>

                    {noBackend() && recordingSince > 0 && (
                      <button
                        type="button"
                        onClick={async () => {
                          if (!recorderRef.current) return;
                          const rec = recorderRef.current;
                          recorderRef.current = null;
                          setRecordingSince(0);
                          try {
                            const { base64, seconds } = await rec.stop();
                            if (seconds < 0.4) return;
                            voiceClipRef.current = base64;
                            handleSend(null, `🎤 Voice message (${seconds.toFixed(1)} s)`, false);
                          } catch (error) {
                            window.dispatchEvent(new CustomEvent('smaran:notice', { detail: { text: `Could not record: ${error.message}` } }));
                          }
                        }}
                        className="h-8 shrink-0 rounded-full border border-rose-500/50 bg-rose-500/20 px-2 flex items-center justify-center gap-1 text-[11px] font-bold text-rose-500 animate-pulse"
                        title="Stop and send the voice message"
                        aria-label="Stop and send voice message"
                      >
                        <Square className="w-3 h-3" /> Send
                      </button>
                    )}
                  </div>

                  <div className="flex items-center gap-1 shrink-0">
                    {activeSection === 'code' && (
                      <button
                        type="button"
                        onClick={(e) => openShieldAt(e.currentTarget)}
                        className={`h-8 rounded-full border px-2 flex items-center gap-1 text-[11px] font-medium cursor-pointer ${
                          approvalMode === 'off'
                            ? 'bg-amber-500/10 border-amber-500/30 text-amber-300'
                            : 'bg-zinc-100/90 dark:bg-white/[0.06] border-zinc-200 dark:border-white/[0.11] text-zinc-700 dark:text-zinc-200'
                        }`}
                        title={`Local Permissions: ${{ manual: 'Request Review', default: 'Default', smart: 'Auto', off: 'Turbo' }[approvalMode] || 'Auto'}`}
                        aria-label="Local permissions policy"
                      >
                        <Shield className="w-3.5 h-3.5" />
                        <span className="hidden xs:inline">{{ manual: 'Review', default: 'Default', smart: 'Auto', off: 'Turbo' }[approvalMode] || 'Auto'}</span>
                        <ChevronDown className="w-3 h-3 opacity-70" />
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => window.dispatchEvent(new CustomEvent('smaran:toggle-dictation'))}
                      className={`sm-circle-btn h-8 w-8 rounded-full flex items-center justify-center transition-all cursor-pointer ${
                        isDictating
                          ? 'bg-rose-500/20 text-rose-500 animate-pulse'
                          : 'text-zinc-600 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-white/[0.08]'
                      }`}
                      title={isDictating ? 'Stop dictating' : 'Dictate — speak and it types for you'}
                      aria-label={isDictating ? 'Stop dictating' : 'Dictate'}
                    >
                      <Mic className="w-4 h-4" />
                    </button>

                    <button
                      type="button"
                      onClick={openVoiceMode}
                      className="sm-circle-btn relative h-8 w-8 rounded-full bg-zinc-900 dark:bg-white text-white dark:text-zinc-950 flex items-center justify-center shadow-sm cursor-pointer shrink-0"
                      title="Speak — Voice conversation"
                      aria-label="Open hands-free voice conversation"
                    >
                      <AudioLines className="w-4 h-4" />
                      <Sparkles className="w-2.5 h-2.5 absolute top-1 right-1 text-amber-400 dark:text-indigo-600" />
                    </button>

                    {streaming ? (
                      <button
                        type="button"
                        onClick={handleStopGeneration}
                        className="composer-compact-send sm:hidden sm-circle-btn w-8 h-8 rounded-full bg-zinc-200 dark:bg-zinc-800 border border-zinc-300 dark:border-zinc-700 flex items-center justify-center shrink-0 cursor-pointer"
                        title="Stop generating"
                        aria-label="Stop response"
                      >
                        <Square className="w-3 h-3 fill-rose-500 text-rose-500" />
                      </button>
                    ) : (
                      <button
                        type="submit"
                        onClick={(e) => { e.preventDefault(); handleSend(e); }}
                        disabled={(!input.trim() && !attachedMentions.length) || directUploading}
                        className="composer-compact-send sm:hidden sm-circle-btn w-8 h-8 rounded-full bg-[#3b82f6] hover:bg-[#2563eb] text-white flex items-center justify-center shrink-0 shadow-sm transition-all cursor-pointer disabled:bg-zinc-200 dark:disabled:bg-zinc-800 disabled:text-zinc-400 disabled:shadow-none"
                        title="Send Message"
                        aria-label="Send Message"
                      >
                        <ArrowRight className="w-4 h-4" />
                      </button>
                    )}
                  </div>

                  {mobileToolsOpen && typeof document !== 'undefined' && createPortal(
                    <>
                      <button
                        type="button"
                        aria-label="Close menu"
                        onClick={() => setMobileToolsOpen(false)}
                        className="fixed inset-0 z-[70] bg-black/40 backdrop-blur-[2px]"
                      />
                      <div
                        data-testid="mobile-plus-menu"
                        role="menu"
                        className="lg-popover fixed left-2 right-2 z-[71] max-h-[70dvh] overflow-y-auto rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#18191c] shadow-2xl"
                        style={{ bottom: 'calc(var(--sm-composer-h, 84px) + 14px + env(safe-area-inset-bottom, 0px))' }}
                      >
                        <button
                          type="button"
                          onClick={() => openPalette('mention')}
                          className="w-full flex items-center gap-3 px-4 py-3 text-left text-sm font-bold text-zinc-900 dark:text-zinc-100 active:bg-zinc-100 dark:active:bg-zinc-800"
                        >
                          <AtSign className="w-4 h-4 text-indigo-500 shrink-0" />
                          <span className="flex-1">Mentions</span>
                          <span className="text-[11px] font-semibold text-zinc-600 dark:text-zinc-400">Agents, docs, files</span>
                        </button>

                        <button
                          type="button"
                          onClick={() => openPalette('action')}
                          className="w-full flex items-center gap-3 px-4 py-3 text-left text-sm font-bold text-zinc-900 dark:text-zinc-100 active:bg-zinc-100 dark:active:bg-zinc-800 border-b border-zinc-200/70 dark:border-zinc-800"
                        >
                          <SquareSlash className="w-4 h-4 text-violet-500 shrink-0" />
                          <span className="flex-1">Actions</span>
                          <span className="text-[11px] font-semibold text-zinc-600 dark:text-zinc-400">/plan, /learn, /vision</span>
                        </button>

                        <button
                          type="button"
                          onClick={() => { setMobileToolsOpen(false); openVoiceMode(); }}
                          className="w-full flex items-center gap-3 px-4 py-3 text-left text-sm font-bold text-zinc-900 dark:text-zinc-100 active:bg-zinc-100 dark:active:bg-zinc-800"
                        >
                          <Volume2 className="w-4 h-4 text-violet-500 shrink-0" />
                          <span className="flex-1">{t('speak', 'Speak')}</span>
                          <span className="text-[11px] font-semibold text-zinc-600 dark:text-zinc-400">Voice conversation</span>
                        </button>

                        {noBackend() && (
                          <button
                            type="button"
                            onClick={async () => {
                              setMobileToolsOpen(false);
                              if (recorderRef.current) return;
                              try {
                                const { startRecording } = await import('../utils/wavRecorder');
                                recorderRef.current = await startRecording();
                                setRecordingSince(Date.now());
                              } catch (error) {
                                window.dispatchEvent(new CustomEvent('smaran:notice', { detail: { text: `Microphone unavailable: ${error.message}` } }));
                              }
                            }}
                            className="w-full flex items-center gap-3 px-4 py-3 text-left text-sm font-bold text-zinc-900 dark:text-zinc-100 active:bg-zinc-100 dark:active:bg-zinc-800"
                          >
                            <Mic className="w-4 h-4 text-rose-500 shrink-0" />
                            <span className="flex-1">{t('record_voice_note', 'Record voice note')}</span>
                            <span className="text-[11px] font-semibold text-zinc-600 dark:text-zinc-400">Send audio clip</span>
                          </button>
                        )}

                        <button
                          type="button"
                          onClick={() => { setMobileToolsOpen(false); fileInputRef.current?.click(); }}
                          disabled={directUploading}
                          className="w-full flex items-center gap-3 px-4 py-3 text-left text-sm font-bold text-zinc-900 dark:text-zinc-100 active:bg-zinc-100 dark:active:bg-zinc-800 disabled:opacity-40"
                        >
                          <Upload className="w-4 h-4 text-indigo-500 shrink-0" />
                          <span className="flex-1">Attach files</span>
                        </button>

                        <button
                          type="button"
                          onClick={() => { enableRag(!isRagEnabled); setMobileToolsOpen(false); }}
                          disabled={directUploading}
                          className="w-full flex items-center gap-3 px-4 py-3 text-left text-sm font-bold text-zinc-900 dark:text-zinc-100 active:bg-zinc-100 dark:active:bg-zinc-800 disabled:opacity-40"
                        >
                          <Brain className="w-4 h-4 text-purple-500 shrink-0" />
                          <span className="flex-1">Answer from my files</span>
                          <span className={`text-[11px] font-black ${isRagEnabled ? 'text-purple-500' : 'text-zinc-400'}`}>
                            {isRagEnabled ? 'ON' : 'OFF'}
                          </span>
                        </button>

                        <button
                          type="button"
                          onClick={() => { enableWebSearch(!isWebSearchEnabled); setMobileToolsOpen(false); }}
                          disabled={directUploading}
                          className="w-full flex items-center gap-3 px-4 py-3 text-left text-sm font-bold text-zinc-900 dark:text-zinc-100 active:bg-zinc-100 dark:active:bg-zinc-800 disabled:opacity-40"
                        >
                          <Globe className="w-4 h-4 text-blue-500 shrink-0" />
                          <span className="flex-1">Search the live web</span>
                          <span className={`text-[11px] font-black ${isWebSearchEnabled ? 'text-blue-500' : 'text-zinc-400'}`}>
                            {isWebSearchEnabled ? 'ON' : 'OFF'}
                          </span>
                        </button>

                        {activeSection === 'code' && (
                          <button
                            type="button"
                            onClick={() => {
                              setCodeTeam((on) => { try { localStorage.setItem('sm_code_team', on ? '0' : '1'); } catch {} return !on; });
                              setMobileToolsOpen(false);
                            }}
                            className="w-full flex items-center gap-3 px-4 py-3 text-left text-sm font-bold text-zinc-900 dark:text-zinc-100 active:bg-zinc-100 dark:active:bg-zinc-800"
                          >
                            <Users className="w-4 h-4 text-cyan-500 shrink-0" />
                            <span className="flex-1">Multi-Agent Team</span>
                            <span className={`text-[11px] font-black ${codeTeam ? 'text-cyan-400' : 'text-zinc-400'}`}>
                              {codeTeam ? 'ON' : 'OFF'}
                            </span>
                          </button>
                        )}

                        <button
                          type="button"
                          disabled={enhancing || !(input || '').trim()}
                          onClick={() => { setMobileToolsOpen(false); enhancePrompt(); }}
                          className="w-full flex items-center gap-3 px-4 py-3 text-left text-sm font-bold text-zinc-900 dark:text-zinc-100 active:bg-zinc-100 dark:active:bg-zinc-800 disabled:opacity-40"
                        >
                          <Wand2 className="w-4 h-4 text-fuchsia-500 shrink-0" />
                          <span className="flex-1">Enhance prompt</span>
                        </button>

                        <button
                          type="button"
                          onClick={() => { setMobileToolsOpen(false); setComparePrompt(input); setIsModelCompareOpen(true); }}
                          className="w-full flex items-center gap-3 px-4 py-3 text-left text-sm font-bold text-zinc-900 dark:text-zinc-100 active:bg-zinc-100 dark:active:bg-zinc-800"
                        >
                          <Sparkles className="w-4 h-4 text-indigo-500 shrink-0" />
                          <span className="flex-1">Compare Models</span>
                        </button>

                        <div className="flex items-center gap-3 px-4 py-3 border-t border-zinc-200 dark:border-zinc-800">
                          <Globe className="w-4 h-4 text-indigo-500 shrink-0" />
                          <span className="flex-1 text-sm font-bold text-zinc-900 dark:text-zinc-100">Reply in</span>
                          <select
                            aria-label="Reply language"
                            value={selectedLanguage}
                            onChange={(e) => setSelectedLanguage(e.target.value)}
                            className="text-sm font-bold text-zinc-900 dark:text-zinc-100 bg-transparent outline-none"
                          >
                            {LANGUAGES.map((l) => (
                              <option key={l.code} value={l.code} className="bg-white dark:bg-zinc-900">{l.flag} {l.name}</option>
                            ))}
                          </select>
                        </div>
                      </div>
                    </>,
                    document.body,
                  )}
                </div>
              </>
            );
          })()}

          <PlusMenuPortal
            open={plusMenuOpen}
            anchor={plusMenuAt}
            onClose={() => setPlusMenuOpen(false)}
            onOpenMentions={() => openPalette('mention')}
            onOpenActions={() => openPalette('action')}
            onAttachFiles={() => fileInputRef.current?.click()}
            onAttachFolder={() => folderInputRef.current?.click()}
            onOpenApp={(appId) => openChatApp(appId)}
            isWebSearchEnabled={isWebSearchEnabled}
            onToggleWebSearch={(v) => enableWebSearch(v)}
            isRagEnabled={isRagEnabled}
            onToggleRag={(v) => enableRag(v)}
            codeTeam={codeTeam}
            onToggleCodeTeam={() => setCodeTeam((on) => { try { localStorage.setItem('sm_code_team', on ? '0' : '1'); } catch {} return !on; })}
            autoCorrect={autoCorrect}
            onToggleAutoCorrect={() => { toggleAutoCorrect(); notify(autoCorrect ? 'Auto-correct before sending is off.' : 'Auto-correct before sending is on.'); }}
            onEnhancePrompt={enhancePrompt}
            enhancing={enhancing}
            canEnhance={Boolean((input || '').trim())}
            onOpenCompare={() => { setComparePrompt(input); setIsModelCompareOpen(true); }}
            selectedLanguage={selectedLanguage}
            languages={LANGUAGES}
            onChangeLanguage={(lang) => setSelectedLanguage(lang)}
            activeSection={activeSection}
          />

          <ModelSelectorPortal
            open={modelMenuOpen}
            anchor={modelMenuAt}
            onClose={() => setModelMenuOpen(false)}
            selectedModel={selectedModel}
            onSelectModel={onSelectModel}
            codeTeam={codeTeam}
            onSetCodeTeam={(on) => setCodeTeam(() => { try { localStorage.setItem('sm_code_team', on ? '1' : '0'); } catch {} return on; })}
            activeSection={activeSection}
            apiBase={API_BASE}
            fetchWithAuth={fetchWithAuth}
            onOpenUsage={onOpenAnalytics}
            onOpenModelHub={onOpenModelHub}
          />

          <ShieldPolicyPortal
            open={shieldMenuOpen}
            anchor={shieldMenuAt}
            onClose={() => setShieldMenuOpen(false)}
            approvalMode={approvalMode}
            onSelectApprovalMode={selectApprovalMode}
            codeAutonomy={codeAutonomy}
            onToggleAutonomy={() => setCodeAutonomy((lvl) => {
              const next = lvl === 'factory' ? 'standard' : 'factory';
              try { localStorage.setItem('sm_code_autonomy', next); } catch {}
              return next;
            })}
            activeSection={activeSection}
          />

          <ComposerAutocompletePortal
            open={Boolean(paletteState)}
            mode={paletteState?.mode || 'mention'}
            anchor={paletteAnchor}
            items={paletteItems}
            activeIndex={safePaletteIndex}
            onHoverIndex={setPaletteIndex}
            onSelect={handlePaletteSelect}
            onClose={() => setPaletteState(null)}
            mentionCategory={mentionCategory}
            onMentionCategoryChange={(cat) => { setMentionCategory(cat); setPaletteIndex(0); }}
            query={paletteState?.query || ''}
            loading={mentionsLoading}
            workspaceOpen={Boolean(workspaceStatus?.open)}
          />

          {/* Row 1: Full-width clean Antigravity textarea */}
          <div className="composer-input w-full relative min-w-0 flex items-center order-first">
            <textarea
              ref={composerRef}
              value={input}
              onChange={handleInputChange}
              onKeyDown={(e) => {
                if (paletteState) {
                  if (e.key === 'ArrowDown') {
                    e.preventDefault();
                    setPaletteIndex((i) => (paletteItems.length ? (i + 1) % paletteItems.length : 0));
                    return;
                  }
                  if (e.key === 'ArrowUp') {
                    e.preventDefault();
                    setPaletteIndex((i) => (paletteItems.length ? (i - 1 + paletteItems.length) % paletteItems.length : 0));
                    return;
                  }
                  if ((e.key === 'Enter' && !e.shiftKey) || e.key === 'Tab') {
                    if (paletteItems.length > 0) {
                      e.preventDefault();
                      handlePaletteSelect(paletteItems[safePaletteIndex]);
                      return;
                    }
                  }
                  if (e.key === 'Escape') {
                    e.preventDefault();
                    setPaletteState(null);
                    return;
                  }
                }
                const isShortcut = e.ctrlKey || e.metaKey;
                if (isShortcut) {
                  const allowedKeys = ['c', 'x', 'v', 'a', 'z', 'y', 'ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'];
                  if (allowedKeys.includes(e.key.toLowerCase()) || allowedKeys.includes(e.key)) return;
                }
                if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); handleSend(e); }
              }}
              onPaste={(e) => {
                e.stopPropagation();
                // A copied file or a screenshot (Win+Shift+S, then Ctrl+V) is attached,
                // not pasted as nothing; plain text pastes as usual.
                const pasted = Array.from(e.clipboardData?.files || []);
                if (pasted.length) { e.preventDefault(); uploadDropped(pasted); }
              }}
              onCopy={(e) => e.stopPropagation()}
              onCut={(e) => e.stopPropagation()}
              placeholder={
                activeSection === 'code'
                  ? (workspaceStatus?.open
                      ? `Ask anything in ${String(workspaceStatus.root).split(/[\\/]/).filter(Boolean).pop()}, @ to mention, / for actions`
                      : t('ask_anything_placeholder', 'Ask anything, @ to mention, / for actions'))
                  : isRagEnabled
                    ? 'Ask from uploaded files, @ to mention, / for actions'
                    : t('ask_anything_placeholder', 'Ask anything, @ to mention, / for actions')
              }
              disabled={streaming || directUploading}
              rows={1}
              className="w-full bg-transparent border-none outline-none focus:outline-none focus:ring-0 text-[13.5px] sm:text-sm text-zinc-900 dark:text-zinc-100 font-medium placeholder:text-zinc-400 dark:placeholder:text-zinc-500 resize-none min-h-[38px] max-h-36 py-1.5 px-1 leading-relaxed"
            />
            {isTranslating && (
              <span className="absolute right-2 top-1.5 text-[10px] text-indigo-500 font-bold animate-pulse">Translating...</span>
            )}
          </div>
        </form>
      </div>

      {/* Sources Detail Modal */}
      {selectedRef && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/50 dark:bg-black/70 backdrop-blur-xs p-0 sm:p-4 animate-in fade-in duration-150">
          <div className="w-full sm:max-w-xl bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 rounded-t-3xl sm:rounded-3xl shadow-2xl overflow-hidden flex flex-col max-h-[85vh] sm:max-h-[75vh]">
            <div className="px-6 py-4 border-b border-zinc-200 dark:border-zinc-900 bg-zinc-55 dark:bg-zinc-900/30 flex items-center justify-between">
              <h3 className="text-sm font-extrabold text-zinc-950 dark:text-white flex items-center gap-2">
                <FileText className="w-4.5 h-4.5 text-indigo-650 dark:text-indigo-400" />
                Context Source Reference Detail
              </h3>
              <button
                onClick={() => setSelectedRef(null)}
                className="text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-white rounded-lg p-1.5 hover:bg-zinc-100 dark:hover:bg-zinc-900 border border-zinc-200 dark:border-transparent hover:border-zinc-300 dark:hover:border-zinc-800 transition-all cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="p-6 overflow-y-auto space-y-4 text-sm flex-1 text-left font-bold">
              <div className="flex justify-between items-center bg-zinc-50 dark:bg-zinc-900/40 border border-zinc-200 dark:border-zinc-850/85 p-3.5 rounded-2xl text-xs">
                <span className="text-zinc-900 dark:text-zinc-350">Document: {selectedRef.document_name}</span>
                <span className="text-indigo-700 dark:text-indigo-400 font-mono">RRF Rank Score: {selectedRef.rrf_score.toFixed(5)}</span>
              </div>
              <div className="space-y-1.5">
                <span className="text-[10px] text-zinc-550 dark:text-zinc-500 font-black uppercase tracking-widest pl-1">Retrieved Segment Content</span>
                <div className="p-4 bg-zinc-50 dark:bg-zinc-900/60 border border-zinc-200 dark:border-zinc-900 rounded-2xl font-mono text-[11px] leading-relaxed text-zinc-950 dark:text-zinc-300 whitespace-pre-wrap select-text max-h-[350px] overflow-y-auto text-left">
                  {selectedRef.text}
                </div>
              </div>
            </div>
            <div className="px-6 py-4 bg-zinc-50 dark:bg-zinc-900/30 border-t border-zinc-200 dark:border-zinc-900 flex justify-end">
              <button
                onClick={() => setSelectedRef(null)}
                className="px-5 py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold uppercase tracking-wider rounded-xl cursor-pointer transition-all shadow-md shadow-indigo-500/10"
              >
                Close reference details
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Document Content Preview Modal */}
      {selectedFilePreview && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-md p-4 animate-in fade-in duration-150">
          <div className="w-full max-w-2xl bg-zinc-950 border border-indigo-500/30 rounded-3xl shadow-2xl overflow-hidden flex flex-col max-h-[85vh] text-left">
            <div className="px-6 py-4 border-b border-zinc-800 bg-zinc-900/60 flex items-center justify-between">
              <div className="flex items-center gap-3">
                <div className="p-2 rounded-xl bg-indigo-500/20 border border-indigo-500/30 text-indigo-400">
                  <FileText className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-sm font-black text-white flex items-center gap-2">
                    {selectedFilePreview.name}
                    <span className="px-2 py-0.5 text-[9px] font-bold uppercase rounded-md bg-indigo-500/20 text-indigo-300 border border-indigo-500/30">
                      INGESTED PREVIEW
                    </span>
                  </h3>
                  <p className="text-[11px] text-zinc-600 dark:text-zinc-400 mt-0.5">Ingested Document Content & Vector Indexing Details</p>
                </div>
              </div>
              <button
                onClick={() => setSelectedFilePreview(null)}
                className="p-1.5 text-zinc-600 dark:text-zinc-400 hover:text-white bg-zinc-900 hover:bg-zinc-800 rounded-xl border border-zinc-800 transition-colors cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-6 overflow-y-auto space-y-3 font-semibold text-xs flex-1">
              <div className="flex items-center justify-between text-[10px] text-zinc-600 dark:text-zinc-400 font-bold uppercase tracking-wider">
                <span>Extracted Text Content</span>
                <span>Type: {selectedFilePreview.file_type || 'Text/Document'}</span>
              </div>
              <div className="p-4 bg-black/60 border border-zinc-800/80 rounded-2xl font-mono text-[11px] leading-relaxed text-indigo-200 whitespace-pre-wrap select-text max-h-[400px] overflow-y-auto">
                {selectedFilePreview.content_preview}
              </div>
            </div>

            <div className="px-6 py-3 border-t border-zinc-800 bg-zinc-900/40 flex justify-end">
              <button
                onClick={() => setSelectedFilePreview(null)}
                className="px-5 py-2 bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-bold rounded-xl transition-all cursor-pointer shadow-md"
              >
                Close Preview
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Side-by-Side Multi-Model Answer Comparison Matrix Modal */}
      <ModelCompareModal
        isOpen={isModelCompareOpen}
        onClose={() => setIsModelCompareOpen(false)}
        initialPrompt={comparePrompt || input}
        token={token}
        apiBase={API_BASE}
        isRagEnabled={isRagEnabled}
      />

      {/* In-Built Browser Drawer embedded in SMARAN Code */}
      <CodeBrowserDrawer
        open={isCodeBrowserOpen && activeSection === 'code'}
        onClose={() => setIsCodeBrowserOpen(false)}
      />

      <ChatAppsConnectModal
        isOpen={chatAppsOpen}
        onClose={() => setChatAppsOpen(false)}
      />

      {/* J.A.R.V.I.S. / Iron Man / Matrix Cyberpunk Holographic 3D Hands-Free Voice Assistant */}
      <HackerVoiceAssistant
        cameraCall={cameraCall}
        isOpen={isVoiceModeOpen}
        onClose={closeVoiceMode}
        onSendQuery={(queryText) => handleSendVoicePrompt(queryText)}
        onSendVisionQuery={(queryText, imageBase64) => handleSendVisionPrompt(queryText, imageBase64)}
        isSpeakingAudio={isSpeakingAudio}
        speechProgress={speechProgress}
        stopSpeaking={stopSpeaking}
        speakText={speakText}
        selectedLanguage={selectedLanguage}
        setSelectedLanguage={setSelectedLanguage}
        languages={LANGUAGES}
        voiceAiResponse={voiceAiResponse}
        activeModelDisplay={activeModelDisplay}
        telemetry={telemetry}
        API_BASE={API_BASE}
        token={token}
        audioEnabled={audioEnabled}
        autoSpeakEnabled={autoSpeakEnabled}
        setAudioEnabled={setAudioEnabled}
        setAutoSpeakEnabled={setAutoSpeakEnabled}
        onAttachFiles={() => fileInputRef.current?.click()}
        onUploadFolder={() => folderInputRef.current?.click()}
        isRagEnabled={isRagEnabled}
        setIsRagEnabled={setIsRagEnabled}
        isWebSearchEnabled={isWebSearchEnabled}
        setIsWebSearchEnabled={setIsWebSearchEnabled}
        onClearChat={handleClearCurrentChat}
        wakeWordSupported={!isNativeApp() && WakeWordListener.isSupported()}
        wakeWordEnabled={wakeWordEnabled}
        wakePhrase={wakePhrase}
        onToggleWakeWord={() => setWakeWordEnabled((value) => !value)}
      />
    </div>
  );
};

export default ChatArea;
