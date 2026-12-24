// The posters the README shows: headings and panels on the glowing dark ground. See docs/SCREENSHOTS.md.

/** A poster's size, in CSS pixels; the file is `SCALE` times that. */
export const POSTER = { width: 1200, height: 800 };

/**
 * Draws a poster in the page, over everything, and answers its PNG.
 *
 * `texts` are `{ x, y, lines, kind }`, the kind being `title`, `list` or `caption` (a caption is centred on `x`).
 * `panels` are `{ x, y, width, image }`, `image` a captured PNG; one that runs past the edge is cut off by it.
 */
export async function drawPoster(page, { texts, panels }) {
  await page.resize(POSTER.width, POSTER.height);
  await page.call(
    async (texts, panels) => {
      const host = document.body.createDiv();
      host.id = 'shot-poster';
      host.setAttribute('style', 'position: fixed; inset: 0; z-index: 99999;');
      // A shadow root, so that neither Obsidian's styles nor the theme's reach in.
      const root = host.attachShadow({ mode: 'open' });
      const style = document.createElement('style');
      style.textContent = `
        * { box-sizing: border-box; }
        .poster {
          position: absolute; inset: 0; overflow: hidden; font-family: Inter, sans-serif; color: #c6d4fe;
          background:
            radial-gradient(ellipse 330px 560px at 540px 460px, rgb(17 48 135 / 95%), rgb(17 45 122 / 60%) 45%, transparent),
            radial-gradient(ellipse 560px 760px at 420px 380px, rgb(20 44 104 / 65%), transparent),
            #0c0c0e;
        }
        .edge {
          position: absolute; inset: 0; border-radius: 48px;
          box-shadow: inset 0 0 0 1.5px rgb(104 142 204 / 75%), inset 0 0 14px rgb(94 134 200 / 60%), inset 0 0 44px rgb(62 96 160 / 45%);
        }
        .text { position: absolute; white-space: nowrap; }
        .title { font-size: 49px; font-weight: 800; line-height: 57px; text-transform: uppercase; }
        .list { font-size: 37px; font-weight: 600; line-height: 45px; }
        .caption { font-size: 19px; font-weight: 600; transform: translateX(-50%); }
        .panel { position: absolute; border-radius: 12px; overflow: hidden; box-shadow: 0 0 34px rgb(0 0 0 / 60%); }
        .panel img { display: block; width: 100%; }
        .panel::after {
          content: ''; position: absolute; inset: 0; border-radius: inherit;
          box-shadow: inset 0 0 0 1.5px rgb(96 138 208 / 85%), inset 0 0 12px rgb(80 124 200 / 65%);
        }`;
      const poster = document.createElement('div');
      poster.className = 'poster';
      const add = (className, css) => {
        const el = document.createElement('div');
        el.className = className;
        Object.assign(el.style, css);
        poster.append(el);
        return el;
      };
      for (const { x, y, width, image } of panels) {
        const img = document.createElement('img');
        img.src = `data:image/png;base64,${image}`;
        await img.decode();
        add('panel', { left: `${x}px`, top: `${y}px`, width: `${width}px` }).append(img);
      }
      for (const { x, y, lines, kind } of texts) {
        const el = add(`text ${kind}`, { left: `${x}px`, top: `${y}px` });
        lines.forEach(line => (el.appendChild(document.createElement('div')).textContent = line));
      }
      add('edge', {});
      root.append(style, poster);
      await document.fonts.ready;
      await __shot.sleep(500);
    },
    texts,
    panels.map(panel => ({ ...panel, image: panel.image.toString('base64') }))
  );
  const flat = await page.capture({ x: 0, y: 0, ...POSTER });
  // The corners outside the glow are transparent, for a light page.
  const rounded = await page.call(async data => {
    document.getElementById('shot-poster').remove();
    const image = new Image();
    image.src = `data:image/png;base64,${data}`;
    await image.decode();
    const canvas = document.createElement('canvas');
    canvas.width = image.width;
    canvas.height = image.height;
    const context = canvas.getContext('2d');
    context.roundRect(0, 0, image.width, image.height, (48 / 1200) * image.width);
    context.clip();
    context.drawImage(image, 0, 0);
    return canvas.toDataURL('image/png').split(',')[1];
  }, flat.toString('base64'));
  return Buffer.from(rounded, 'base64');
}
