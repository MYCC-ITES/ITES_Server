import DOMPurify from 'dompurify';

const LANGUAGE_LABELS = {
  bash: 'Bash',
  sh: 'Bash',
  shell: 'Bash',
  powershell: 'PowerShell',
  pwsh: 'PowerShell',
  ps1: 'PowerShell',
  python: 'Python',
  py: 'Python',
  javascript: 'JavaScript',
  js: 'JavaScript',
  typescript: 'TypeScript',
  ts: 'TypeScript',
  java: 'Java',
  html: 'HTML',
  css: 'CSS',
  scss: 'SCSS',
  json: 'JSON',
  yaml: 'YAML',
  yml: 'YAML',
  sql: 'SQL',
  xml: 'XML',
  c: 'C',
  cpp: 'C++',
  csharp: 'C#',
  go: 'Go',
  rust: 'Rust',
  php: 'PHP',
  ruby: 'Ruby',
  mermaid: 'Mermaid',
  mmd: 'Mermaid',
  md: 'Markdown',
  markdown: 'Markdown',
  text: '纯文本',
  txt: '纯文本',
  plaintext: '纯文本',
};

const LANGUAGE_ALIASES = {
  sh: 'bash',
  shell: 'bash',
  pwsh: 'powershell',
  ps1: 'powershell',
  py: 'python',
  js: 'javascript',
  ts: 'typescript',
  yml: 'yaml',
  mmd: 'mermaid',
  md: 'markdown',
  txt: 'text',
  plaintext: 'text',
};

let mermaidLoader = null;

function getMermaid() {
  if (!mermaidLoader) {
    mermaidLoader = import('mermaid').then((module) => {
      const mermaid = module.default || module;
      mermaid.initialize({
        startOnLoad: false,
        securityLevel: 'strict',
        theme: 'base',
        fontFamily: 'Archivo, system-ui, sans-serif',
        themeVariables: {
          primaryColor: '#fff9ee',
          primaryTextColor: '#111111',
          primaryBorderColor: '#111111',
          secondaryColor: '#ffce5c',
          tertiaryColor: '#86ccca',
          lineColor: '#111111',
          textColor: '#111111',
          mainBkg: '#fff9ee',
          nodeBorder: '#111111',
          clusterBkg: '#fff3d6',
          clusterBorder: '#111111',
          edgeLabelBackground: '#fff9ee',
        },
        flowchart: {
          htmlLabels: false,
          curve: 'basis',
        },
      });
      return mermaid;
    });
  }
  return mermaidLoader;
}

function normalizeLanguage(value) {
  const language = String(value || '')
    .toLowerCase()
    .trim();
  return LANGUAGE_ALIASES[language] || language;
}

function detectLanguage(source) {
  const text = source.trim();
  if (!text) {
    return 'text';
  }
  if (
    /^(flowchart|graph|sequenceDiagram|classDiagram|stateDiagram|erDiagram|gantt|pie|journey|gitGraph)\b/.test(
      text,
    )
  ) {
    return 'mermaid';
  }
  if (/public\s+(class|static)|System\.out|#include\b/.test(text)) {
    return 'java';
  }
  if (/^\s*(def|class)\s+\w+.*:/m.test(text) && /(print\(|import |from )/.test(text)) {
    return 'python';
  }
  if (/(function\s+\w|=>|const\s+\w+\s*=|let\s+\w+\s*=|console\.)/.test(text)) {
    return 'javascript';
  }
  if (/(Get-\w+|\$env:|param\s*\()/.test(text)) {
    return 'powershell';
  }
  if (/^#!.*\b(bash|sh)\b|^\s*(echo|sudo|apt|npm|git|ls|cd)\s/m.test(text)) {
    return 'bash';
  }
  if (/^\s*[{[]/.test(text) && /["']\w+["']\s*:/.test(text)) {
    return 'json';
  }
  if (/<([a-z][\w-]*)(\s|>)/i.test(text)) {
    return 'html';
  }
  return 'text';
}

function languageLabel(language) {
  return LANGUAGE_LABELS[language] || language.toUpperCase() || '纯文本';
}

async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const textarea = document.createElement('textarea');
    textarea.value = text;
    textarea.setAttribute('readonly', '');
    textarea.style.position = 'fixed';
    textarea.style.opacity = '0';
    document.body.append(textarea);
    textarea.select();
    let copied;
    try {
      copied = document.execCommand('copy');
    } catch {
      copied = false;
    }
    textarea.remove();
    return copied;
  }
}

function actionButton(label, title) {
  const button = document.createElement('button');
  button.type = 'button';
  button.textContent = label;
  button.title = title;
  return button;
}

function renderMermaid(source, wrapper, diagram, toggle) {
  const id = `mermaid-${Date.now()}-${Math.random().toString(36).slice(2)}`;
  getMermaid()
    .then((mermaid) => mermaid.render(id, source))
    .then(({ svg }) => {
      diagram.replaceChildren(
        DOMPurify.sanitize(svg, {
          USE_PROFILES: { svg: true, svgFilters: true },
          RETURN_DOM_FRAGMENT: true,
        }),
      );
    })
    .catch(() => {
      wrapper.dataset.view = 'source';
      toggle.hidden = true;
      diagram.textContent = '';
    });
}

function codeSource(node) {
  const clone = node.cloneNode(true);
  clone.querySelectorAll('br').forEach((lineBreak) => {
    lineBreak.replaceWith('\n');
  });
  return clone.textContent;
}

function enhanceCodeBlock(pre) {
  if (pre.closest('.code-block')) {
    return;
  }
  const codeElement = pre.querySelector('code');
  const source = codeSource(codeElement || pre);
  const classMatch = (codeElement?.className || pre.className || '').match(
    /(?:language|lang)-([a-z0-9_-]+)/i,
  );
  const language = normalizeLanguage(
    pre.dataset.language || classMatch?.[1] || detectLanguage(source),
  );
  const isMermaid = language === 'mermaid';

  const wrapper = document.createElement('div');
  wrapper.className = 'code-block';
  wrapper.dataset.language = language;
  pre.parentNode.insertBefore(wrapper, pre);

  const head = document.createElement('div');
  head.className = 'code-block-head';

  const languageNode = document.createElement('span');
  languageNode.className = 'code-block-lang';
  languageNode.textContent = languageLabel(language);

  const actions = document.createElement('div');
  actions.className = 'code-block-actions';

  const copyButton = actionButton('复制', '复制代码');
  copyButton.addEventListener('click', async () => {
    const copied = await copyText(source);
    copyButton.textContent = copied ? '已复制' : '复制失败';
    window.setTimeout(() => {
      copyButton.textContent = '复制';
    }, 1500);
  });

  let toggle = null;
  let diagram;
  if (isMermaid) {
    toggle = actionButton('源码', '切换图表与源码');
    toggle.addEventListener('click', () => {
      const showSource = wrapper.dataset.view !== 'source';
      wrapper.dataset.view = showSource ? 'source' : 'diagram';
      toggle.textContent = showSource ? '图表' : '源码';
    });
    actions.append(toggle);
  }
  actions.append(copyButton);
  head.append(languageNode, actions);

  wrapper.append(head, pre);
  if (isMermaid) {
    diagram = document.createElement('div');
    diagram.className = 'code-block-diagram';
    diagram.setAttribute('aria-live', 'polite');
    wrapper.append(diagram);
    wrapper.dataset.view = 'diagram';
    renderMermaid(source, wrapper, diagram, toggle);
  }
}

export function enhanceCodeBlocks(root) {
  if (!root) {
    return;
  }
  root.querySelectorAll('pre').forEach(enhanceCodeBlock);
}
