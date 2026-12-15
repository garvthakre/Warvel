import type { Side, StatKey } from '@/config';
import type { MatchResult, RoundResult } from '@/game';

export interface ResultPosterOptions {
  playerSide: Side;
  match: MatchResult;
  rounds: readonly RoundResult[];
  artMap?: Record<string, string>;
  siteHost?: string;
}

function statShortLabel(stat: StatKey): string {
  return stat.toUpperCase();
}

function loadImage(src: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    if (typeof Image === 'undefined') {
      resolve(null);
      return;
    }
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

function drawFitTop(
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement,
  x: number,
  y: number,
  w: number,
  h: number
): void {
  if (!img.naturalWidth || !img.naturalHeight) return;
  const scale = Math.max(w / img.naturalWidth, h / img.naturalHeight);
  const drawW = img.naturalWidth * scale;
  const drawH = img.naturalHeight * scale;
  const dx = x + (w - drawW) / 2;
  const dy = y;

  ctx.save();
  ctx.beginPath();
  ctx.rect(x, y, w, h);
  ctx.clip();
  ctx.drawImage(img, dx, dy, drawW, drawH);
  ctx.restore();
}

function drawTruncatedText(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  maxWidth: number
): void {
  let out = text.toUpperCase();
  if (ctx.measureText(out).width <= maxWidth) {
    ctx.fillText(out, x, y);
    return;
  }
  while (out.length > 1 && ctx.measureText(`${out}...`).width > maxWidth) {
    out = out.slice(0, -1);
  }
  ctx.fillText(`${out}...`, x, y);
}

/**
 * Renders a 900x560 Warvel Match Poster PNG on an HTML5 Canvas
 * with the match outcome, score, and all 4 drafted character portraits.
 */
export async function renderResultPosterBlob(
  options: ResultPosterOptions
): Promise<Blob | null> {
  if (typeof document === 'undefined') return null;

  const { playerSide, match, rounds, artMap = {}, siteHost } = options;
  const canvas = document.createElement('canvas');
  canvas.width = 900;
  canvas.height = 560;

  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  // Load all 4 drafted portraits in parallel
  const loadedImages = await Promise.all(
    rounds.map((round) => {
      const src = round.playerCard.image ?? artMap[round.playerCard.id];
      return src ? loadImage(src) : Promise.resolve(null);
    })
  );

  // Background & Faction Split Washes
  ctx.fillStyle = '#0B0D10';
  ctx.fillRect(0, 0, 900, 560);

  const leftWash = ctx.createRadialGradient(200, 150, 20, 200, 150, 440);
  leftWash.addColorStop(0, 'rgba(245, 130, 32, 0.28)');
  leftWash.addColorStop(1, 'rgba(11, 13, 16, 0)');
  ctx.fillStyle = leftWash;
  ctx.fillRect(0, 0, 900, 560);

  const rightWash = ctx.createRadialGradient(720, 150, 20, 720, 150, 440);
  rightWash.addColorStop(0, 'rgba(54, 201, 104, 0.24)');
  rightWash.addColorStop(1, 'rgba(11, 13, 16, 0)');
  ctx.fillStyle = rightWash;
  ctx.fillRect(0, 0, 900, 560);

  // Outer architectural frame
  ctx.strokeStyle = '#27303C';
  ctx.lineWidth = 3;
  ctx.strokeRect(20, 20, 860, 520);

  // Top Header
  const sideHex = playerSide === 'avengers' ? '#F58220' : '#36C968';
  const sideLabel = playerSide === 'avengers' ? 'TEAM AVENGERS' : 'TEAM DOOM';

  ctx.fillStyle = '#F3F5F8';
  ctx.font = '800 32px "Big Shoulders Display", Impact, "Arial Narrow", sans-serif';
  ctx.fillText('WARVEL', 48, 68);

  ctx.fillStyle = sideHex;
  ctx.font = '700 15px ui-monospace, SFMono-Regular, monospace';
  ctx.textAlign = 'right';
  ctx.fillText(sideLabel, 852, 66);
  ctx.textAlign = 'left';

  // Outcome Headline
  const outcomeColor =
    match.outcome === 'win'
      ? '#22A06B'
      : match.outcome === 'loss'
        ? '#D13834'
        : '#64748B';
  const headlineWord =
    match.outcome === 'win'
      ? 'WIN'
      : match.outcome === 'loss'
        ? 'LOSS'
        : 'DRAW';

  ctx.fillStyle = outcomeColor;
  ctx.fillRect(48, 96, 10, 76);

  ctx.fillStyle = '#F3F5F8';
  ctx.font = '800 62px "Big Shoulders Display", Impact, "Arial Narrow", sans-serif';
  ctx.fillText(
    `${headlineWord}  ${match.playerRoundsWon}-${match.botRoundsWon}`,
    74,
    152
  );

  ctx.fillStyle = '#919DAB';
  ctx.font = '600 20px system-ui, -apple-system, sans-serif';
  ctx.fillText(match.title, 74, 184);

  // Four Drafted Character Cards
  const startX = 48;
  const gap = 20;
  const cardW = 186;
  const cardH = 236;

  rounds.forEach((round, idx) => {
    const x = startX + idx * (cardW + gap);
    const y = 218;
    const card = round.playerCard;
    const isHero = card.side === 'hero';
    const cardBorder = isHero ? '#F58220' : '#36C968';
    const portraitBg = isHero ? '#241409' : '#0E1B13';

    ctx.fillStyle = '#181E27';
    ctx.fillRect(x, y, cardW, cardH);
    ctx.strokeStyle = cardBorder;
    ctx.lineWidth = 2;
    ctx.strokeRect(x, y, cardW, cardH);

    // Portrait frame
    const boxX = x + 8;
    const boxY = y + 8;
    const boxW = cardW - 16;
    const boxH = 148;
    ctx.fillStyle = portraitBg;
    ctx.fillRect(boxX, boxY, boxW, boxH);

    const img = loadedImages[idx];
    if (img) {
      drawFitTop(ctx, img, boxX, boxY, boxW, boxH);
      const scrim = ctx.createLinearGradient(0, boxY + boxH - 42, 0, boxY + boxH);
      scrim.addColorStop(0, 'rgba(24, 30, 39, 0)');
      scrim.addColorStop(1, 'rgba(24, 30, 39, 0.85)');
      ctx.fillStyle = scrim;
      ctx.fillRect(boxX, boxY + boxH - 42, boxW, 42);
    }

    // W / L / D badge
    const badgeLetter =
      round.outcome === 'player' ? 'W' : round.outcome === 'bot' ? 'L' : 'D';
    ctx.fillStyle =
      round.outcome === 'player'
        ? '#22A06B'
        : round.outcome === 'bot'
          ? '#D13834'
          : '#3C4858';
    ctx.fillRect(x + cardW - 44, y + 16, 28, 24);
    ctx.fillStyle = '#F3F5F8';
    ctx.font = '700 15px ui-monospace, SFMono-Regular, monospace';
    ctx.fillText(badgeLetter, x + cardW - 35, y + 33);

    // Name & Stat
    ctx.fillStyle = '#F3F5F8';
    ctx.font = '800 22px "Big Shoulders Display", Impact, "Arial Narrow", sans-serif';
    drawTruncatedText(ctx, card.name, x + 14, y + 188, cardW - 28);

    ctx.fillStyle = '#919DAB';
    ctx.font = '700 14px ui-monospace, SFMono-Regular, monospace';
    ctx.fillText(
      `${statShortLabel(round.stat)} ${round.playerStatValue}`,
      x + 14,
      y + 216
    );
  });

  // Bottom Footer Line
  ctx.fillStyle = '#919DAB';
  ctx.font = '700 14px ui-monospace, SFMono-Regular, monospace';
  const footerRight = siteHost ? `PLAY AT ${siteHost.toUpperCase()}` : 'BLIND 4-CARD DRAFT';
  ctx.fillText('BLIND 4-CARD DRAFT', 48, 508);
  ctx.textAlign = 'right';
  ctx.fillText(footerRight, 852, 508);
  ctx.textAlign = 'left';

  return new Promise((resolve) => {
    canvas.toBlob((blob) => resolve(blob), 'image/png');
  });
}
