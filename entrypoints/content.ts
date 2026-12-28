import type {
  BoundingBox,
  RuntimeMessage,
  StepActionType,
} from '../services/types';

export default defineContentScript({
  matches: ['<all_urls>'],
  runAt: 'document_idle',
  main() {
    let isTracking = false;
    let isPaused = false;
    let autoHighlight = true;
    let lastUrl = location.href;
    const inputDebounceTimers = new WeakMap<HTMLElement, number>();

    function isSensitiveElement(el: HTMLElement): boolean {
      if (el.getAttribute('data-sensitive') === 'true') return true;
      if (el instanceof HTMLInputElement) {
        if (el.type === 'password') return true;
        const ac = (el.autocomplete || '').toLowerCase();
        if (
          ac.includes('password') ||
          ac.includes('cc-') ||
          ac.includes('one-time-code')
        ) {
          return true;
        }
      }
      return false;
    }

    function extractSmartLabel(el: HTMLElement): string {
      const ariaLabel = el.getAttribute('aria-label')?.trim();
      if (ariaLabel) return ariaLabel.slice(0, 60);

      const labelledBy = el.getAttribute('aria-labelledby');
      if (labelledBy) {
        const refText = labelledBy
          .split(/\s+/)
          .map((id) => document.getElementById(id)?.textContent?.trim() || '')
          .join(' ')
          .trim();
        if (refText) return refText.slice(0, 60);
      }

      if (el.id) {
        const label = document.querySelector(
          `label[for="${CSS.escape(el.id)}"]`,
        );
        const labelText = label?.textContent?.trim();
        if (labelText) return labelText.slice(0, 60);
      }

      const closestLabel = el.closest('label');
      if (closestLabel && closestLabel !== el) {
        const clone = closestLabel.cloneNode(true) as HTMLElement;
        clone.querySelectorAll('input,select,textarea').forEach((n) => n.remove());
        const text = clone.textContent?.trim();
        if (text) return text.slice(0, 60);
      }

      const innerText = (el.innerText || el.textContent || '')
        .replace(/\s+/g, ' ')
        .trim();
      if (innerText) return innerText.slice(0, 60);

      const placeholder = el.getAttribute('placeholder')?.trim();
      if (placeholder) return placeholder.slice(0, 60);

      const title = el.getAttribute('title')?.trim();
      if (title) return title.slice(0, 60);

      const name = el.getAttribute('name')?.trim();
      if (name) return name.slice(0, 60);

      if (el.id) return el.id.slice(0, 60);

      return el.tagName.toLowerCase();
    }

    function getBoundingBox(el: HTMLElement): BoundingBox | undefined {
      const rect = el.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return undefined;
      return {
        x: Math.round(rect.left),
        y: Math.round(rect.top),
        width: Math.round(rect.width),
        height: Math.round(rect.height),
      };
    }

    function findInteractiveTarget(target: EventTarget | null): HTMLElement | null {
      if (!(target instanceof HTMLElement)) return null;
      const interactiveSelector = [
        'button',
        'a[href]',
        '[role="button"]',
        '[role="tab"]',
        '[role="menuitem"]',
        '[role="option"]',
        '[role="link"]',
        'input[type="submit"]',
        'input[type="button"]',
        'summary',
        '[data-mitsuki-track]',
      ].join(',');

      const matched = target.closest(interactiveSelector) as HTMLElement | null;
      if (matched) return matched;

      // Fallback if element has pointer cursor and concise text
      const style = window.getComputedStyle(target);
      if (style.cursor === 'pointer') {
        return target;
      }
      return null;
    }

    function sendStep(
      actionType: StepActionType,
      el?: HTMLElement,
      inputValue?: string,
    ) {
      if (!isTracking || isPaused) return;

      const boundingBox = el ? getBoundingBox(el) : undefined;
      const msg: RuntimeMessage = {
        type: 'DOM_STEP_CAPTURED',
        payload: {
          actionType,
          pageTitle: document.title || location.hostname,
          urlPath: location.pathname + (location.hash || ''),
          elementLabel: el ? extractSmartLabel(el) : document.title || 'Halaman',
          elementTag: el ? el.tagName.toLowerCase() : 'document',
          inputValue,
          boundingBox,
          viewportSize: {
            width: window.innerWidth,
            height: window.innerHeight,
          },
          dpr: window.devicePixelRatio || 1,
        },
      };

      chrome.runtime.sendMessage(msg).catch(() => {
        // Service worker may not be active
      });
    }

    function flashSubtleCue(el: HTMLElement) {
      if (!autoHighlight) return;
      const rect = el.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;

      const ring = document.createElement('div');
      ring.setAttribute('data-mitsuki-cue', 'true');
      Object.assign(ring.style, {
        position: 'fixed',
        left: `${rect.left - 3}px`,
        top: `${rect.top - 3}px`,
        width: `${rect.width + 6}px`,
        height: `${rect.height + 6}px`,
        border: '2px solid rgba(239, 68, 68, 0.85)',
        borderRadius: '6px',
        boxShadow: '0 0 0 4px rgba(239, 68, 68, 0.2)',
        pointerEvents: 'none',
        zIndex: '2147483647',
        transition: 'opacity 300ms ease-out',
        opacity: '1',
      });
      document.documentElement.appendChild(ring);
      window.setTimeout(() => {
        ring.style.opacity = '0';
        window.setTimeout(() => ring.remove(), 320);
      }, 280);
    }

    function onClick(ev: MouseEvent) {
      if (!isTracking || isPaused || ev.button !== 0) return;
      const el = findInteractiveTarget(ev.target);
      if (!el) return;
      if (
        el instanceof HTMLInputElement &&
        !['submit', 'button', 'checkbox', 'radio'].includes(el.type)
      ) {
        return;
      }
      flashSubtleCue(el);
      sendStep('click', el);
    }

    function commitInputStep(el: HTMLInputElement | HTMLTextAreaElement) {
      if (!isTracking || isPaused) return;
      const existing = inputDebounceTimers.get(el);
      if (existing) {
        window.clearTimeout(existing);
        inputDebounceTimers.delete(el);
      }
      const value = isSensitiveElement(el)
        ? '[KATA SANDI]'
        : (el.value || '').trim().slice(0, 120);
      if (!value) return;
      sendStep('input', el, value);
    }

    function onInput(ev: Event) {
      if (!isTracking || isPaused) return;
      const target = ev.target;
      if (
        !(target instanceof HTMLInputElement) &&
        !(target instanceof HTMLTextAreaElement)
      ) {
        return;
      }
      if (['checkbox', 'radio', 'button', 'submit'].includes(target.type)) {
        return;
      }
      const existing = inputDebounceTimers.get(target);
      if (existing) window.clearTimeout(existing);
      const timerId = window.setTimeout(() => commitInputStep(target), 1500);
      inputDebounceTimers.set(target, timerId);
    }

    function onKeyDown(ev: KeyboardEvent) {
      if (!isTracking || isPaused) return;
      if (ev.key !== 'Enter' && ev.key !== 'Tab') return;
      const target = ev.target;
      if (
        target instanceof HTMLInputElement ||
        target instanceof HTMLTextAreaElement
      ) {
        if (inputDebounceTimers.has(target)) {
          commitInputStep(target);
        }
      }
    }

    function onChange(ev: Event) {
      if (!isTracking || isPaused) return;
      const target = ev.target;
      if (target instanceof HTMLSelectElement) {
        const selectedText =
          target.options[target.selectedIndex]?.text?.trim() || target.value;
        sendStep('select', target, selectedText);
      } else if (
        target instanceof HTMLInputElement &&
        (target.type === 'checkbox' || target.type === 'radio')
      ) {
        const value =
          target.type === 'checkbox'
            ? target.checked
              ? 'Aktif'
              : 'Nonaktif'
            : extractSmartLabel(target);
        sendStep('select', target, value);
      }
    }

    function checkNavigationChange() {
      if (!isTracking || isPaused) return;
      if (location.href !== lastUrl) {
        lastUrl = location.href;
        sendStep('navigate');
      }
    }

    // Observe SPA history changes
    const origPushState = history.pushState.bind(history);
    history.pushState = function (...args) {
      origPushState(...args);
      checkNavigationChange();
    };
    const origReplaceState = history.replaceState.bind(history);
    history.replaceState = function (...args) {
      origReplaceState(...args);
      checkNavigationChange();
    };

    window.addEventListener('popstate', checkNavigationChange);
    window.addEventListener('hashchange', checkNavigationChange);
    document.addEventListener('click', onClick, true);
    document.addEventListener('input', onInput, true);
    document.addEventListener('keydown', onKeyDown, true);
    document.addEventListener('change', onChange, true);

    chrome.runtime.onMessage.addListener(
      (message: RuntimeMessage, _sender, sendResponse) => {
        if (message.type === 'CONTENT_SET_TRACKING') {
          isTracking = message.payload.active;
          isPaused = message.payload.paused;
          autoHighlight = message.payload.autoHighlight;
          lastUrl = location.href;
          sendResponse({ ok: true });
          return true;
        }
        if (message.type === 'CONTENT_GET_PAGE_INFO') {
          sendResponse({
            pageTitle: document.title || location.hostname,
            urlPath: location.pathname + (location.hash || ''),
            viewportSize: {
              width: window.innerWidth,
              height: window.innerHeight,
            },
            dpr: window.devicePixelRatio || 1,
          });
          return true;
        }
        return false;
      },
    );

    // Re-sync with active background session on full page reload
    chrome.runtime
      .sendMessage({ type: 'GET_SESSION_STATE' } satisfies RuntimeMessage)
      .then((state) => {
        if (state && (state.status === 'recording' || state.status === 'paused')) {
          isTracking = true;
          isPaused = state.status === 'paused';
          autoHighlight = state.autoHighlight ?? true;
          if (!isPaused) {
            sendStep('navigate');
          }
        }
      })
      .catch(() => {});
  },
});
