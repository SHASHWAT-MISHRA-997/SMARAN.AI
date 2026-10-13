import config from './playwright.config.js';
export default {...config, use:{...config.use,baseURL:'http://127.0.0.1:5197'}, webServer:{...config.webServer,command:'node ./node_modules/vite/bin/vite.js --port 5197 --host 127.0.0.1 --strictPort',url:'http://127.0.0.1:5197'}, projects:[{name:'chromium',use:{...config.projects[0].use,launchOptions:{executablePath:process.env.SMARAN_QA_CHROMIUM}}}]};
