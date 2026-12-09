import { useEffect, useState } from 'react';

export const DISPLAY_LANGUAGES = [
  'English',
  'Hindi',
  'Hinglish',
  'Bengali',
  'Tamil',
  'Telugu',
  'Marathi',
  'Gujarati',
  'Kannada',
  'Malayalam',
  'Punjabi',
  'Spanish',
  'French',
  'German',
  'Japanese',
];

const LANG_CODES = {
  English: 'en',
  Hindi: 'hi',
  Hinglish: 'hi-Latn',
  Bengali: 'bn',
  Tamil: 'ta',
  Telugu: 'te',
  Marathi: 'mr',
  Gujarati: 'gu',
  Kannada: 'kn',
  Malayalam: 'ml',
  Punjabi: 'pa',
  Spanish: 'es',
  French: 'fr',
  German: 'de',
  Japanese: 'ja',
};

const TRANSLATIONS = {
  Hindi: {
    chat: 'चैट',
    code: 'कोड',
    new_conversation: 'नई बातचीत',
    new_coding_task: 'नया कोडिंग कार्य',
    all_agents: 'सभी एजेंट',
    live_browser: 'लाइव ब्राउज़र',
    settings: 'सेटिंग्स',
    clear_history: 'इतिहास साफ़ करें',
    settings_preferences: 'सेटिंग्स और प्राथमिकताएं',
    general_theme: 'सामान्य और थीम',
    display_language: 'प्रदर्शन भाषा',
    interface_theme_mode: 'इंटरफ़ेस थीम मोड',
    dark_mode: 'डार्क मोड',
    light_mode: 'लाइट मोड',
    system_mode: 'सिस्टम',
    done: 'पूर्ण',
    ask_anything_placeholder: 'कुछ भी पूछें, @ से उल्लेख करें, / से एक्शन चुनें',
    send_message: 'संदेश भेजें',
    live_browser_title: 'लाइव ब्राउज़र',
    start: 'शुरू करें',
    open: 'खोलें',
    personalization: 'वैयक्तिकरण',
    account_profile: 'खाता और प्रोफ़ाइल',
    appearance: 'दिखावट',
    voice_speech: 'आवाज़ और वाणी',
    software_updates: 'सॉफ़्टवेयर अपडेट',
    developer: 'डेवलपर',
    ai_provider: 'AI प्रदाता',
    memory: 'मेमोरी',
    connectors_devices: 'कनेक्टर और डिवाइस',
    mobile_pets: 'मोबाइल पेट्स',
    desktop_pets: 'डेस्कटॉप पेट्स',
    search_settings: 'सेटिंग्स खोजें...',
    appearance_theme: 'दिखावट और थीम',
    research: 'रिसर्च',
    specialist_library: 'विशेषज्ञ लाइब्रेरी',
    search_agents: 'एजेंट और स्टूडियो खोजें',
    record_voice_note: 'वॉइस नोट रिकॉर्ड करें',
    speak: 'बोलें',
  },
  Hinglish: {
    chat: 'Chat',
    code: 'Code',
    new_conversation: 'Nayi Baatcheet',
    new_coding_task: 'Naya Coding Task',
    all_agents: 'Sabhi Agents',
    live_browser: 'Live Browser',
    settings: 'Settings',
    clear_history: 'History Clear Karein',
    settings_preferences: 'Settings aur Preferences',
    general_theme: 'General aur Theme',
    display_language: 'Display Language (Bhasha)',
    interface_theme_mode: 'Interface Theme Mode',
    dark_mode: 'Dark Mode',
    light_mode: 'Light Mode',
    system_mode: 'System',
    done: 'Done (Theek hai)',
    ask_anything_placeholder: 'Kuch bhi poochein, @ se mention karein, / se actions lein',
    send_message: 'Message Bhejein',
    live_browser_title: 'Live Browser',
    start: 'Start Karein',
    open: 'Kholein',
    personalization: 'Personalization',
    account_profile: 'Account aur Profile',
    appearance: 'Appearance (Look)',
    voice_speech: 'Voice aur Awaaz',
    software_updates: 'Software Updates',
    developer: 'Developer',
    ai_provider: 'AI Provider',
    memory: 'Memory (Yaad)',
    connectors_devices: 'Connectors aur Devices',
    mobile_pets: 'Mobile Pets',
    desktop_pets: 'Desktop Pets',
    search_settings: 'Settings dhoondhein...',
    appearance_theme: 'Appearance aur Theme',
    research: 'Research',
    specialist_library: 'Specialist Library',
    search_agents: 'Agents aur studios dhoondhein',
    record_voice_note: 'Voice note record karein',
    speak: 'Bolein',
  },
  Bengali: {
    chat: 'চ্যাট',
    code: 'কোড',
    new_conversation: 'নতুন কথোপকথন',
    new_coding_task: 'নতুন কোডিং কাজ',
    all_agents: 'সব এজেন্ট',
    live_browser: 'লাইভ ব্রাউজার',
    settings: 'সেটিংস',
    clear_history: 'ইতিহাস মুছুন',
    settings_preferences: 'সেটিংস এবং পছন্দসমূহ',
    display_language: 'প্রদর্শনের ভাষা',
    done: 'সম্পন্ন',
    ask_anything_placeholder: 'যেকোনো কিছু জিজ্ঞাসা করুন, @ দিয়ে উল্লেখ করুন, / দিয়ে অ্যাকশন নিন',
    start: 'শুরু করুন',
    open: 'খুলুন',
  },
  Tamil: {
    chat: 'அரட்டை',
    code: 'குறியீடு',
    new_conversation: 'புதிய உரையாடல்',
    new_coding_task: 'புதிய குறியீட்டு பணி',
    all_agents: 'அனைத்து முகவர்கள்',
    live_browser: 'நேரடி உலாவி',
    settings: 'அமைப்புகள்',
    clear_history: 'வரலாற்றை அழி',
    settings_preferences: 'அமைப்புகள் மற்றும் விருப்பங்கள்',
    display_language: 'காட்சி மொழி',
    done: 'முடிந்தது',
    start: 'தொடங்கு',
    open: 'திற',
  },
  Telugu: {
    chat: 'చాట్',
    code: 'కోడ్',
    new_conversation: 'కొత్త సంభాషణ',
    new_coding_task: 'కొత్త కోడింగ్ పని',
    all_agents: 'అన్ని ఏజెంట్లు',
    live_browser: 'లైవ్ బ్రౌజర్',
    settings: 'సెట్టింగ్‌లు',
    clear_history: 'చరిత్రను తుడిచివేయి',
    settings_preferences: 'సెట్టింగ్‌లు & ప్రాధాన్యతలు',
    display_language: 'ప్రదర్శన భాష',
    done: 'పూర్తయింది',
    start: 'ప్రారంభించు',
    open: 'తెరవండి',
  },
  Marathi: {
    chat: 'चॅट',
    code: 'कोड',
    new_conversation: 'नवीन संवाद',
    new_coding_task: 'नवीन कोडिंग कार्य',
    all_agents: 'सर्व एजंट्स',
    live_browser: 'लाइव्ह ब्राउझर',
    settings: 'सेटिंग्ज',
    clear_history: 'इतिहास साफ करा',
    settings_preferences: 'सेटिंग्ज आणि प्राधान्ये',
    display_language: 'प्रदर्शन भाषा',
    done: 'पूर्ण',
    start: 'सुरू करा',
    open: 'उघडा',
  },
  Gujarati: {
    chat: 'ચેટ',
    code: 'કોડ',
    new_conversation: 'નવી વાતચીત',
    new_coding_task: 'નવું કોડિંગ કાર્ય',
    all_agents: 'બધા એજન્ટ્સ',
    live_browser: 'લાઇવ બ્રાઉઝર',
    settings: 'સેટિંગ્સ',
    clear_history: 'ઇતિહાસ સાફ કરો',
    settings_preferences: 'સેટિંગ્સ અને પસંદગીઓ',
    display_language: 'ડિસ્પ્લે ભાષા',
    done: 'પૂર્ણ',
    start: 'શરૂ કરો',
    open: 'ખોલો',
  },
  Kannada: {
    chat: 'ಚಾಟ್',
    code: 'ಕೋಡ್',
    new_conversation: 'ಹೊಸ ಸಂಭಾಷಣೆ',
    new_coding_task: 'ಹೊಸ ಕೋಡಿಂಗ್ ಕಾರ್ಯ',
    all_agents: 'ಎಲ್ಲಾ ಏಜೆಂಟ್‌ಗಳು',
    live_browser: 'ಲೈವ್ ಬ್ರೌಸರ್',
    settings: 'ಸೆಟ್ಟಿಂಗ್‌ಗಳು',
    clear_history: 'ಇತಿಹಾಸ ಅಳಿಸಿ',
    settings_preferences: 'ಸೆಟ್ಟಿಂಗ್‌ಗಳು ಮತ್ತು ಆದ್ಯತೆಗಳು',
    display_language: 'ಪ್ರದರ್ಶನ ಭಾಷೆ',
    done: 'ಮುಗಿದಿದೆ',
    start: 'ಪ್ರಾರಂಭಿಸಿ',
    open: 'ತೆರೆಯಿರಿ',
  },
  Malayalam: {
    chat: 'ചാറ്റ്',
    code: 'കോഡ്',
    new_conversation: 'പുതിയ സംഭാഷണം',
    new_coding_task: 'പുതിയ കോഡിംഗ് ജോലി',
    all_agents: 'എല്ലാ ഏജന്റുമാരും',
    live_browser: 'ലൈവ് ബ്രൗസർ',
    settings: 'ക്രമീകരണങ്ങൾ',
    clear_history: 'ചരിത്രം മായ്ക്കുക',
    settings_preferences: 'ക്രമീകരണങ്ങളും മുൻഗണനകളും',
    display_language: 'ഡിസ്പ്ലേ ഭാഷ',
    done: 'പൂർത്തിയായി',
    start: 'ആരംഭിക്കുക',
    open: 'തുറക്കുക',
  },
  Punjabi: {
    chat: 'ਚੈਟ',
    code: 'ਕੋਡ',
    new_conversation: 'ਨਵੀਂ ਗੱਲਬਾਤ',
    new_coding_task: 'ਨਵਾਂ ਕੋਡਿੰਗ ਕੰਮ',
    all_agents: 'ਸਾਰੇ ਏਜੰਟ',
    live_browser: 'ਲਾਈਵ ਬ੍ਰਾਊਜ਼ਰ',
    settings: 'ਸੈਟਿੰਗਾਂ',
    clear_history: 'ਇਤਿਹਾਸ ਸਾਫ਼ ਕਰੋ',
    settings_preferences: 'ਸੈਟਿੰਗਾਂ ਅਤੇ ਤਰਜੀਹਾਂ',
    display_language: 'ਡਿਸਪਲੇ ਭਾਸ਼ਾ',
    done: 'ਮੁਕੰਮਲ',
    start: 'ਸ਼ੁਰੂ ਕਰੋ',
    open: 'ਖੋਲ੍ਹੋ',
  },
  Spanish: {
    chat: 'Chat',
    code: 'Código',
    new_conversation: 'Nueva conversación',
    new_coding_task: 'Nueva tarea de código',
    all_agents: 'Todos los agentes',
    live_browser: 'Navegador en vivo',
    settings: 'Ajustes',
    clear_history: 'Borrar historial',
    settings_preferences: 'Ajustes y preferencias',
    general_theme: 'General y tema',
    display_language: 'Idioma de visualización',
    interface_theme_mode: 'Modo de tema',
    dark_mode: 'Modo oscuro',
    light_mode: 'Modo claro',
    system_mode: 'Sistema',
    done: 'Listo',
    ask_anything_placeholder: 'Pregunta lo que quieras, @ para mencionar, / para acciones',
    send_message: 'Enviar mensaje',
    live_browser_title: 'Navegador en vivo y uso del equipo',
    start: 'Iniciar',
    open: 'Abrir',
  },
  French: {
    chat: 'Discussion',
    code: 'Code',
    new_conversation: 'Nouvelle conversation',
    new_coding_task: 'Nouvelle tâche de code',
    all_agents: 'Tous les agents',
    live_browser: 'Navigateur en direct',
    settings: 'Paramètres',
    clear_history: "Effacer l'historique",
    settings_preferences: 'Paramètres et préférences',
    general_theme: 'Général et thème',
    display_language: "Langue d'affichage",
    interface_theme_mode: 'Mode de thème',
    dark_mode: 'Mode sombre',
    light_mode: 'Mode clair',
    system_mode: 'Système',
    done: 'Terminé',
    ask_anything_placeholder: 'Demandez n’importe quoi, @ pour mentionner, / pour actions',
    send_message: 'Envoyer le message',
    live_browser_title: 'Navigateur en direct et contrôle PC',
    start: 'Démarrer',
    open: 'Ouvrir',
  },
  German: {
    chat: 'Chat',
    code: 'Code',
    new_conversation: 'Neues Gespräch',
    new_coding_task: 'Neue Code-Aufgabe',
    all_agents: 'Alle Agenten',
    live_browser: 'Live-Browser',
    settings: 'Einstellungen',
    clear_history: 'Verlauf löschen',
    settings_preferences: 'Einstellungen & Präferenzen',
    general_theme: 'Allgemein & Design',
    display_language: 'Anzeigesprache',
    interface_theme_mode: 'Design-Modus',
    dark_mode: 'Dunkelmodus',
    light_mode: 'Hellmodus',
    system_mode: 'System',
    done: 'Fertig',
    ask_anything_placeholder: 'Frag alles, @ zum Erwähnen, / für Aktionen',
    send_message: 'Nachricht senden',
    live_browser_title: 'Live-Browser & Computernutzung',
    start: 'Starten',
    open: 'Öffnen',
  },
  Japanese: {
    chat: 'チャット',
    code: 'コード',
    new_conversation: '新しい会話',
    new_coding_task: '新しいコーディング作業',
    all_agents: 'すべてのエージェント',
    live_browser: 'ライブブラウザ',
    settings: '設定',
    clear_history: '履歴を消去',
    settings_preferences: '設定と環境設定',
    general_theme: '一般とテーマ',
    display_language: '表示言語',
    interface_theme_mode: 'テーマモード',
    dark_mode: 'ダークモード',
    light_mode: 'ライトモード',
    system_mode: 'システム',
    done: '完了',
    ask_anything_placeholder: '何でも質問してください、@ でメンション、/ でアクション',
    send_message: 'メッセージを送信',
    live_browser_title: 'ライブブラウザとPC操作',
    start: '開始',
    open: '開く',
  },
};

export function langCode(language) {
  return LANG_CODES[language] || 'en';
}

export function getDisplayLanguage() {
  try {
    const saved = localStorage.getItem('sm_display_language');
    return DISPLAY_LANGUAGES.includes(saved) ? saved : 'English';
  } catch {
    return 'English';
  }
}

export function setDisplayLanguage(lang) {
  const normalized = DISPLAY_LANGUAGES.includes(lang) ? lang : 'English';
  try {
    localStorage.setItem('sm_display_language', normalized);
  } catch {
    /* ignore storage errors */
  }
  if (typeof document !== 'undefined') {
    document.documentElement.lang = LANG_CODES[normalized] || 'en';
    document.documentElement.dataset.displayLang = normalized;
  }
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('smaran:language-change', { detail: { language: normalized } }));
  }
  return normalized;
}

export function translate(language, key, fallback) {
  const table = TRANSLATIONS[language];
  return (table && table[key]) || fallback;
}

export function useDisplayLanguage() {
  const [language, setLangState] = useState(getDisplayLanguage);

  useEffect(() => {
    const onChange = (event) => {
      const next = event?.detail?.language || getDisplayLanguage();
      setLangState(next);
    };
    window.addEventListener('smaran:language-change', onChange);
    window.addEventListener('storage', onChange);
    return () => {
      window.removeEventListener('smaran:language-change', onChange);
      window.removeEventListener('storage', onChange);
    };
  }, []);

  const setLanguage = (next) => {
    const applied = setDisplayLanguage(next);
    setLangState(applied);
    return applied;
  };

  const t = (key, fallback) => translate(language, key, fallback);
  return { language, setLanguage, t };
}
