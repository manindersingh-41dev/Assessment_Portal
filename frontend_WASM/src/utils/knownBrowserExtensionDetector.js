const EXTENSION_SIGNATURES = [
  {
    name: 'Grammarly',
    selectors: [
      '[data-gr-ext-installed]',
      '[data-new-gr-c-s-check-loaded]',
      '[data-grammarly-shadow-root]',
      'grammarly-desktop-integration',
      '[id*="grammarly" i]',
      '[class*="grammarly" i]',
    ],
  },
  {
    name: 'LanguageTool',
    selectors: [
      '[data-lt-installed]',
      'lt-toolbar',
      'lt-div',
      '[id*="languagetool" i]',
      '[class*="languagetool" i]',
    ],
  },
  {
    name: 'QuillBot',
    selectors: [
      '[id*="quillbot" i]',
      '[class*="quillbot" i]',
      '[data-quillbot]',
      '[id*="qb-inline" i]',
      '[class*="qb-inline" i]',
    ],
  },
  ...[
    ['Wordtune', 'wordtune'],
    ['Sider', 'sider'],
    ['Monica', 'monica'],
    ['Merlin', 'merlin'],
    ['HARPA AI', 'harpa'],
    ['MaxAI', 'maxai'],
    ['AI Blaze', 'aiblaze'],
    ['Copilot', 'copilot'],
    ['ChatGPT assistant', 'chatgpt'],
    ['Gemini assistant', 'gemini'],
    ['Claude assistant', 'claude'],
    ['Perplexity assistant', 'perplexity'],
  ].map(([name, marker]) => ({
    name,
    selectors: [
      `[id*="${marker}" i]`,
      `[class*="${marker}" i]`,
      `[data-${marker}]`,
    ],
  })),
];

export const EXTENSION_MARKER_ATTRIBUTES = [
  'id',
  'class',
  'src',
  'href',
  'type',
  'data-gr-ext-installed',
  'data-new-gr-c-s-check-loaded',
  'data-grammarly-shadow-root',
  'data-lt-installed',
  'data-quillbot',
  'data-wordtune',
  'data-sider',
  'data-monica',
  'data-merlin',
  'data-harpa',
  'data-maxai',
  'data-aiblaze',
  'data-copilot',
  'data-chatgpt',
  'data-gemini',
  'data-claude',
  'data-perplexity',
  'data',
  'data-gramm',
];

const BROWSER_EXTENSION_SCRIPT_PROTOCOLS = new Set([
  'chrome-extension:',
  'moz-extension:',
  'safari-web-extension:',
  'ms-browser-extension:',
  'edge-extension:',
]);

const hasBrowserExtensionScript = (root) => (
  Array.from(root.querySelectorAll('script[src]')).some((script) => {
    const source = script.getAttribute('src');
    try {
      const scriptUrl = new URL(source, root.location?.href || window.location.href);
      return BROWSER_EXTENSION_SCRIPT_PROTOCOLS.has(scriptUrl.protocol);
    } catch {
      return false;
    }
  })
);

const EXTENSION_URL_PATTERN = /^(chrome-extension|moz-extension|safari-web-extension|ms-browser-extension|edge-extension):\/\/([^/]*)/i;
const URL_ATTRIBUTES = ['src', 'href', 'data'];

// The app's own root; elements inside it are never removed.
const isInsideAppRoot = (element) => Boolean(element.closest?.('#root'));

const extensionIdFromElement = (element) => {
  for (const attribute of URL_ATTRIBUTES) {
    const value = element.getAttribute?.(attribute);
    const match = value ? EXTENSION_URL_PATTERN.exec(value.trim()) : null;
    if (match) return match[2] || match[1];
  }
  return null;
};

/**
 * Generic extension detection (works for extensions not in the named list):
 * - an element that loads anything from a browser-extension address;
 * - a custom element (tag with a dash) that this page never registered;
 * - Grammarly's attribute markers.
 * Returns [{ name, element }] where `name` identifies one extension.
 */
// Elements that point at an extension address, or carry Grammarly's markers.
// Matched anywhere on the page with one fast selector query.
const EXTENSION_MARKER_SELECTOR = [
  ...URL_ATTRIBUTES.map((attribute) => `[${attribute}*="extension:" i]`),
  '[data-gramm]',
  '[data-grammarly-shadow-root]',
].join(',');

const HTML_NAMESPACE = 'http://www.w3.org/1999/xhtml';

// Unregistered custom elements (tag with a dash) are only counted OUTSIDE the
// app's own #root. Libraries the portal uses may render dashed tags inside it,
// and those must never warn a student who has no extensions.
const findForeignCustomElements = (root) => {
  const found = [];
  const scopes = Array.from(root.documentElement?.children || [])
    .flatMap((child) => (child === root.body ? Array.from(child.children) : [child]))
    .filter((element) => element.id !== 'root' && element.tagName !== 'HEAD');
  scopes.forEach((scope) => {
    [scope, ...scope.querySelectorAll('*')].forEach((element) => {
      const tagName = element.tagName?.toLowerCase() || '';
      if (
        tagName.includes('-')
        && element.namespaceURI === HTML_NAMESPACE
        && !window.customElements?.get(tagName)
      ) {
        found.push({ name: `Browser extension element <${tagName}>`, element });
      }
    });
  });
  return found;
};

export const findGenericExtensionElements = (root = document) => {
  const found = [];
  root.querySelectorAll(EXTENSION_MARKER_SELECTOR).forEach((element) => {
    const extensionId = extensionIdFromElement(element);
    if (extensionId) {
      found.push({ name: `Browser extension (${extensionId.slice(0, 12)})`, element });
    } else if (element.hasAttribute('data-gramm') || element.hasAttribute('data-grammarly-shadow-root')) {
      found.push({ name: 'Grammarly', element });
    }
  });
  const seen = new Set(found.map(({ element }) => element));
  findForeignCustomElements(root).forEach((entry) => {
    if (!seen.has(entry.element)) found.push(entry);
  });
  return found;
};

/**
 * Remove elements that extensions added to the page (outside the app's own
 * root, so the portal's own editor and fields are never touched).
 */
export const removeExtensionElements = (root = document) => {
  findGenericExtensionElements(root).forEach(({ element }) => {
    if (!isInsideAppRoot(element) && element !== root.documentElement && element !== root.body) {
      element.remove();
    }
  });
};

export const detectKnownBrowserExtensions = (root = document) => {
  const detected = EXTENSION_SIGNATURES
    .filter(({ selectors }) => selectors.some((selector) => root.querySelector(selector)))
    .map(({ name }) => name);

  if (hasBrowserExtensionScript(root)) detected.push('Browser extension script');
  findGenericExtensionElements(root).forEach(({ name }) => {
    if (!detected.includes(name)) detected.push(name);
  });
  return detected;
};
