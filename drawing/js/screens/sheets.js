// The slide-up panel with the options for a saved drawing.

import { h, icon, sheet, toast } from '../ui.js';
import { dayLabel, timeLabel, agoText, fileName } from '../model.js';
import { copyDrawing } from '../store.js';

/** Keep drawing, make a copy, save as a picture or delete. `thumbUrl` is the card's picture. */
export function optionsSheet(app, meta, thumbUrl) {
  let asking = false;
  const title = `${dayLabel(meta.updatedAt)}, ${timeLabel(meta.updatedAt)}`;

  sheet((close, refill) => {
    const head = h('div.sheet-head',
      h('img.sheet-thumb', { src: thumbUrl, alt: '', 'data-shape': meta.shape }),
      h('div.sheet-head-text',
        h('h2.sheet-title', { id: 'sheet-title' }, title),
        h('p.sheet-note', `Last changed ${agoText(meta.updatedAt)}`)));

    if (asking) {
      return [head, h('div.confirm',
        h('p.confirm-title', 'Delete this drawing?'),
        h('p.confirm-body', 'It will be gone for good. You can’t get it back.'),
        h('button.btn.danger', {
          type: 'button',
          onclick: async () => {
            close();
            try {
              await app.store.remove(meta.id);
              toast('Drawing deleted');
            } catch {
              toast('That drawing couldn’t be deleted.');
            }
            app.refresh();
          },
        }, 'Yes, delete it'),
        h('button.btn.white', { type: 'button', 'data-autofocus': true, onclick: () => { asking = false; refill(); } }, 'No, keep it'))];
    }

    return [head, h('div.menu',
      h('button.btn.primary.menu-btn', { type: 'button', onclick: () => { close(); app.go('draw', { id: meta.id }); } },
        icon('edit', 26), 'Keep drawing'),
      h('button.btn.white.menu-btn', {
        type: 'button',
        onclick: async () => {
          close();
          try {
            await copyDrawing(app.store, meta.id);
            toast('Copy made');
          } catch {
            toast('The copy couldn’t be made. The device may be full.');
          }
          app.refresh();
        },
      }, icon('copy', 26), 'Make a copy'),
      h('button.btn.white.menu-btn', {
        type: 'button',
        onclick: async () => {
          const blob = await app.store.image(meta.id);
          if (blob) await savePicture(blob, fileName(meta.updatedAt));
          close();
        },
      }, icon('download', 26), 'Save as a picture'),
      h('button.btn.white.menu-btn.danger-text', { type: 'button', onclick: () => { asking = true; refill(); } },
        icon('bin', 26), 'Delete'))];
  }, { labelledBy: 'sheet-title' });
}

/** Share the picture (phones and tablets: "Save Image" lives there) or download it. */
async function savePicture(blob, name) {
  const file = new File([blob], name, { type: 'image/png' });
  const touch = matchMedia('(pointer: coarse)').matches;
  if (touch && navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file], title: 'My drawing' });
      return;
    } catch (e) {
      if (e?.name === 'AbortError') return;
    }
  }
  const url = URL.createObjectURL(blob);
  const a = h('a', { href: url, download: name });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}
