import { memo, useEffect, useRef, useState } from 'react';
import { FS_BLIT, FS_BLUR, FS_GLASS, VS_GLASS, VS_QUAD } from '../../lib/liquidGlassShaders';
import { useUiStore } from '../../store/uiStore';
import type { BackgroundMode } from '../../types/models';

interface LiquidGlassOverlayProps {
  enabled: boolean;
  scope: 'main' | 'relax';
  bgMode: BackgroundMode;
  gradientId: string;
  night: boolean;
  glassBlur: number; // 0..24
  glassOpacity: number; // 20..90
  refractionStrength: number; // 0..100
  motionEnabled: boolean;
  zClassName?: string;
}

const GRADIENT_STOPS: Record<string, { day: [string, string, string]; night: [string, string, string] }> = {
  'coastal-mist': {
    day: ['#c7dce5', '#aecbd7', '#88b3c3'],
    night: ['#0b1929', '#132c45', '#1a3f5c'],
  },
  'coral-dusk': {
    day: ['#e9d4c7', '#d8c0ba', '#98b9c7'],
    night: ['#1b182e', '#2b2742', '#17344a'],
  },
  'lagoon-breeze': {
    day: ['#c4e0db', '#a2cfcb', '#75aeb8'],
    night: ['#092026', '#10343d', '#124852'],
  },
  'nordic-sand': {
    day: ['#e5dfd5', '#d6cfc3', '#bcc9cc'],
    night: ['#171c22', '#232b34', '#1b2f3d'],
  },
};

function compileShader(gl: WebGLRenderingContext, type: number, source: string): WebGLShader | null {
  const shader = gl.createShader(type);
  if (!shader) return null;
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    gl.deleteShader(shader);
    return null;
  }
  return shader;
}

function createProgram(gl: WebGLRenderingContext, vsSrc: string, fsSrc: string): WebGLProgram | null {
  const vs = compileShader(gl, gl.VERTEX_SHADER, vsSrc);
  const fs = compileShader(gl, gl.FRAGMENT_SHADER, fsSrc);
  if (!vs || !fs) return null;
  const prog = gl.createProgram();
  if (!prog) {
    gl.deleteShader(vs);
    gl.deleteShader(fs);
    return null;
  }
  gl.attachShader(prog, vs);
  gl.attachShader(prog, fs);
  gl.linkProgram(prog);
  gl.deleteShader(vs);
  gl.deleteShader(fs);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
    gl.deleteProgram(prog);
    return null;
  }
  return prog;
}

function createLinearTexture(gl: WebGLRenderingContext): WebGLTexture | null {
  const tex = gl.createTexture();
  if (!tex) return null;
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  return tex;
}

function drawGradientBackdrop(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  gradientId: string,
  night: boolean
) {
  const stops = (GRADIENT_STOPS[gradientId] ?? GRADIENT_STOPS['coastal-mist']!)[night ? 'night' : 'day'];
  const rad = (155 * Math.PI) / 180;
  const dx = Math.sin(rad) * w * 0.5;
  const dy = -Math.cos(rad) * h * 0.5;
  const grad = ctx.createLinearGradient(w * 0.5 - dx, h * 0.5 - dy, w * 0.5 + dx, h * 0.5 + dy);
  grad.addColorStop(0, stops[0]);
  grad.addColorStop(0.5, stops[1]);
  grad.addColorStop(1, stops[2]);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);

  const orb1 = ctx.createRadialGradient(w * 0.22, h * 0.2, 0, w * 0.22, h * 0.2, Math.max(w, h) * 0.45);
  orb1.addColorStop(0, night ? 'rgba(94, 234, 212, 0.14)' : 'rgba(255, 255, 255, 0.45)');
  orb1.addColorStop(1, 'rgba(255, 255, 255, 0)');
  ctx.fillStyle = orb1;
  ctx.fillRect(0, 0, w, h);

  const orb2 = ctx.createRadialGradient(w * 0.82, h * 0.78, 0, w * 0.82, h * 0.78, Math.max(w, h) * 0.42);
  orb2.addColorStop(0, night ? 'rgba(56, 189, 248, 0.16)' : 'rgba(14, 165, 233, 0.16)');
  orb2.addColorStop(1, 'rgba(14, 165, 233, 0)');
  ctx.fillStyle = orb2;
  ctx.fillRect(0, 0, w, h);
}

function drawCoverImage(ctx: CanvasRenderingContext2D, img: HTMLImageElement, w: number, h: number) {
  const iw = img.naturalWidth;
  const ih = img.naturalHeight;
  if (!iw || !ih) return;
  const scale = Math.max(w / iw, h / ih);
  const sw = iw * scale;
  const sh = ih * scale;
  const sx = (w - sw) * 0.5;
  const sy = (h - sh) * 0.5;
  ctx.drawImage(img, sx, sy, sw, sh);
}

interface TrackedPanel {
  el: HTMLElement;
  parsedRadius: number;
}

interface PanelQuad {
  cx: number;
  cy: number;
  w: number;
  h: number;
  radius: number;
  zRadius: number;
}

/**
 * Single-context global WebGL Liquid Glass overlay powered by @ybouane/liquidglass GLSL shaders.
 * Performance-tuned 3-tier dirty pipeline:
 *  - `domDirty` (debounced structural DOM change): rescans glass panels & caches border-radius once.
 *  - `rectDirty` (scroll/resize): reads only getBoundingClientRect() on cached panels — ZERO getComputedStyle or texImage2D.
 *  - `backdropDirty` (new OceanCanvas frame @ <=22fps or theme/blur/bg change): uploads texture & runs compact blur FBO once.
 */
export const LiquidGlassOverlay = memo(function LiquidGlassOverlay({
  enabled,
  scope,
  bgMode,
  gradientId,
  night,
  glassBlur,
  glassOpacity,
  refractionStrength,
  motionEnabled,
  zClassName = '-z-[5]',
}: LiquidGlassOverlayProps) {
  const colorPalette = useUiStore((s) => s.colorPalette);
  const language = useUiStore((s) => s.language);
  const fontFamily = useUiStore((s) => s.fontFamily);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const redrawRef = useRef<((backdropChanged: boolean) => void) | null>(null);
  const [restoreNonce, setRestoreNonce] = useState(0);
  const configRef = useRef({
    bgMode,
    gradientId,
    night,
    colorPalette,
    glassBlur,
    glassOpacity,
    refractionStrength,
    motionEnabled,
  });

  configRef.current = {
    bgMode,
    gradientId,
    night,
    colorPalette,
    glassBlur,
    glassOpacity,
    refractionStrength,
    motionEnabled,
  };

  // Trigger instant zero-flicker WebGL redraw whenever sliders/theme/palette/background change
  useEffect(() => {
    redrawRef.current?.(true);
  }, [bgMode, gradientId, night, colorPalette, glassBlur, glassOpacity, refractionStrength, motionEnabled]);

  // Re-measure panel geometry whenever language or font family changes (pill widths & card heights shift)
  useEffect(() => {
    redrawRef.current?.(false);
    void document.fonts?.ready.then(() => {
      redrawRef.current?.(false);
    });
  }, [language, fontFamily]);

  useEffect(() => {
    if (!enabled) {
      document.documentElement.removeAttribute('data-liquid-webgl');
      return;
    }

    const canvas = canvasRef.current;
    if (!canvas) return;

    // Analytical SDF AA makes MSAA unnecessary; disabling antialias/depth/stencil slashes GPU bandwidth
    const gl = canvas.getContext('webgl', {
      alpha: true,
      premultipliedAlpha: true,
      antialias: false,
      depth: false,
      stencil: false,
      preserveDrawingBuffer: false,
      powerPreference: 'default',
    });

    if (!gl) {
      document.documentElement.setAttribute('data-liquid-webgl', 'fallback');
      return;
    }

    const progBlit = createProgram(gl, VS_QUAD, FS_BLIT);
    const progBlur = createProgram(gl, VS_QUAD, FS_BLUR);
    const progGlass = createProgram(gl, VS_GLASS, FS_GLASS);
    if (!progBlit || !progBlur || !progGlass) {
      if (progBlit) gl.deleteProgram(progBlit);
      if (progBlur) gl.deleteProgram(progBlur);
      if (progGlass) gl.deleteProgram(progGlass);
      document.documentElement.setAttribute('data-liquid-webgl', 'fallback');
      return;
    }

    document.documentElement.setAttribute('data-liquid-webgl', 'active');

    const fullQuadBuf = gl.createBuffer();
    if (fullQuadBuf) {
      gl.bindBuffer(gl.ARRAY_BUFFER, fullQuadBuf);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    }

    const panelQuadBuf = gl.createBuffer();
    if (panelQuadBuf) {
      gl.bindBuffer(gl.ARRAY_BUFFER, panelQuadBuf);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-0.5, -0.5, 0.5, -0.5, -0.5, 0.5, 0.5, 0.5]), gl.STATIC_DRAW);
    }

    const bgTex = createLinearTexture(gl);
    const blurTexA = createLinearTexture(gl);
    const blurTexB = createLinearTexture(gl);
    const fboA = gl.createFramebuffer();
    const fboB = gl.createFramebuffer();

    if (!fullQuadBuf || !panelQuadBuf || !bgTex || !blurTexA || !blurTexB || !fboA || !fboB) {
      if (bgTex) gl.deleteTexture(bgTex);
      if (blurTexA) gl.deleteTexture(blurTexA);
      if (blurTexB) gl.deleteTexture(blurTexB);
      if (fboA) gl.deleteFramebuffer(fboA);
      if (fboB) gl.deleteFramebuffer(fboB);
      if (fullQuadBuf) gl.deleteBuffer(fullQuadBuf);
      if (panelQuadBuf) gl.deleteBuffer(panelQuadBuf);
      gl.deleteProgram(progBlit);
      gl.deleteProgram(progBlur);
      gl.deleteProgram(progGlass);
      document.documentElement.setAttribute('data-liquid-webgl', 'fallback');
      return;
    }

    const blurPosLoc = gl.getAttribLocation(progBlur, 'a_pos');
    const blurTexLoc = gl.getUniformLocation(progBlur, 'u_tex');
    const blurDirLoc = gl.getUniformLocation(progBlur, 'u_dir');

    const glassPosLoc = gl.getAttribLocation(progGlass, 'a_pos');
    const loc = {
      bgTex: gl.getUniformLocation(progGlass, 'u_bgTex'),
      blurTex: gl.getUniformLocation(progGlass, 'u_blurTex'),
      center: gl.getUniformLocation(progGlass, 'u_center'),
      size: gl.getUniformLocation(progGlass, 'u_size'),
      radius: gl.getUniformLocation(progGlass, 'u_radius'),
      res: gl.getUniformLocation(progGlass, 'u_res'),
      pad: gl.getUniformLocation(progGlass, 'u_pad'),
      refract: gl.getUniformLocation(progGlass, 'u_refract'),
      chroma: gl.getUniformLocation(progGlass, 'u_chroma'),
      edgeHL: gl.getUniformLocation(progGlass, 'u_edgeHL'),
      spec: gl.getUniformLocation(progGlass, 'u_spec'),
      fresnel: gl.getUniformLocation(progGlass, 'u_fresnel'),
      distort: gl.getUniformLocation(progGlass, 'u_distort'),
      alpha: gl.getUniformLocation(progGlass, 'u_alpha'),
      sat: gl.getUniformLocation(progGlass, 'u_sat'),
      tint: gl.getUniformLocation(progGlass, 'u_tint'),
      zRadius: gl.getUniformLocation(progGlass, 'u_zRadius'),
      brightness: gl.getUniformLocation(progGlass, 'u_brightness'),
      shadowAlpha: gl.getUniformLocation(progGlass, 'u_shadowAlpha'),
      shadowSpread: gl.getUniformLocation(progGlass, 'u_shadowSpread'),
      shadowOffY: gl.getUniformLocation(progGlass, 'u_shadowOffY'),
      bevelMode: gl.getUniformLocation(progGlass, 'u_bevelMode'),
    };

    const stagingCanvas = document.createElement('canvas');
    const stagingCtx = stagingCanvas.getContext('2d');

    let vw = 1;
    let vh = 1;
    let canvasLeft = 0;
    let canvasTop = 0;
    let blurW = 64;
    let blurH = 64;
    let buffersInitialized = false;
    let fboReady = false;
    let disposed = false;
    let rafId: number | null = null;

    let domDirty = true;
    let rectDirty = true;
    let backdropDirty = true;
    let hasUploadedBackdrop = false;
    let activeBlurTex: WebGLTexture = bgTex;
    let lastBackdropUploadTs = 0;
    let lastOceanFrame = -1;
    let staticImgSrc = '';
    let cachedOceanCanvas: HTMLCanvasElement | null = null;

    let trackedPanels: TrackedPanel[] = [];
    let cachedQuads: PanelQuad[] = [];

    const pad = 16;

    const resizeBuffers = () => {
      const cRect = canvas.getBoundingClientRect();
      canvasLeft = cRect.left;
      canvasTop = cRect.top;
      vw = Math.max(1, Math.round(cRect.width || document.documentElement.clientWidth || window.innerWidth));
      vh = Math.max(1, Math.round(cRect.height || document.documentElement.clientHeight || window.innerHeight));

      // Optical refraction sits strictly behind crisp DOM text: 1x CSS pixel resolution cuts fragment fill by 2.25x
      if (buffersInitialized && canvas.width === vw && canvas.height === vh) return;
      canvas.width = vw;
      canvas.height = vh;

      // Compact 0.35x blur FBO upscales cleanly via GL_LINEAR while cutting blur GPU cost ~2x
      blurW = Math.max(64, Math.floor(vw * 0.35));
      blurH = Math.max(64, Math.floor(vh * 0.35));

      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, blurTexA);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, blurW, blurH, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
      gl.bindFramebuffer(gl.FRAMEBUFFER, fboA);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, blurTexA, 0);
      const statusA = gl.checkFramebufferStatus(gl.FRAMEBUFFER);

      gl.bindTexture(gl.TEXTURE_2D, blurTexB);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, blurW, blurH, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
      gl.bindFramebuffer(gl.FRAMEBUFFER, fboB);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, blurTexB, 0);
      const statusB = gl.checkFramebufferStatus(gl.FRAMEBUFFER);

      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.bindTexture(gl.TEXTURE_2D, null);
      fboReady = statusA === gl.FRAMEBUFFER_COMPLETE && statusB === gl.FRAMEBUFFER_COMPLETE;
      buffersInitialized = true;
      stagingCanvas.width = blurW;
      stagingCanvas.height = blurH;
      backdropDirty = true;
      rectDirty = true;
    };

    const runBlurPasses = (blurPx: number): WebGLTexture => {
      if (blurPx <= 0.5 || !fboReady) return bgTex;

      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, null);

      gl.disable(gl.BLEND);
      gl.useProgram(progBlur);
      gl.bindBuffer(gl.ARRAY_BUFFER, fullQuadBuf);
      gl.enableVertexAttribArray(blurPosLoc);
      gl.vertexAttribPointer(blurPosLoc, 2, gl.FLOAT, false, 0, 0);
      gl.viewport(0, 0, blurW, blurH);
      gl.activeTexture(gl.TEXTURE0);
      gl.uniform1i(blurTexLoc, 0);

      // Single H+V pass on 0.35x FBO already spans wide blur; use 2 passes only for extreme blur >= 18px
      const passes = blurPx >= 18 ? 2 : 1;
      const radiusFactor = Math.max(0.5, (blurPx / 10) * 0.92);

      let sourceTex: WebGLTexture = bgTex;
      for (let p = 0; p < passes; p++) {
        const step = radiusFactor * (p === 0 ? 1 : 1.45);
        gl.bindFramebuffer(gl.FRAMEBUFFER, fboA);
        gl.bindTexture(gl.TEXTURE_2D, sourceTex);
        gl.uniform2f(blurDirLoc, step / blurW, 0);
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

        gl.bindFramebuffer(gl.FRAMEBUFFER, fboB);
        gl.bindTexture(gl.TEXTURE_2D, blurTexA);
        gl.uniform2f(blurDirLoc, 0, step / blurH);
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

        sourceTex = blurTexB;
      }

      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      return blurTexB;
    };

    const refreshBackdropIfNeeded = (now: number): boolean => {
      const cfg = configRef.current;
      const isOceanLive = scope === 'relax' || cfg.bgMode === 'ocean';

      if (isOceanLive) {
        if (!cachedOceanCanvas || !cachedOceanCanvas.isConnected) {
          const selector =
            scope === 'relax'
              ? '[data-tide-relax-root="true"] canvas[aria-hidden="true"]'
              : '[data-tide-bg-layer="main"] canvas';
          cachedOceanCanvas = document.querySelector<HTMLCanvasElement>(selector);
        }
        const oceanCanvas = cachedOceanCanvas;
        if (oceanCanvas && oceanCanvas.width > 0 && oceanCanvas.height > 0) {
          const oceanFrame = (oceanCanvas as HTMLCanvasElement & { __tideFrame?: number }).__tideFrame ?? 0;
          // Only upload oceanCanvas AFTER it has finished at least one full paint (never upload a cleared black canvas!)
          if (oceanFrame > 0) {
            const timeReady = now - lastBackdropUploadTs >= 44; // cap live backdrop upload+blur at ~22fps
            if (!hasUploadedBackdrop || backdropDirty || (oceanFrame !== lastOceanFrame && timeReady)) {
              gl.activeTexture(gl.TEXTURE0);
              gl.bindTexture(gl.TEXTURE_2D, bgTex);
              gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, 1);
              gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, oceanCanvas);
              activeBlurTex = runBlurPasses(cfg.glassBlur);
              hasUploadedBackdrop = true;
              backdropDirty = false;
              lastOceanFrame = oceanFrame;
              lastBackdropUploadTs = now;
            }
            return true;
          }
        }
      }

      // Static modes (custom wallpaper / gradient): upload & blur ONCE — ZERO work during scroll!
      if (!backdropDirty && hasUploadedBackdrop) {
        if (scope === 'main' && cfg.bgMode === 'image') {
          const img = document.querySelector<HTMLImageElement>('[data-tide-bg-layer="main"] img');
          if (img && img.src !== staticImgSrc && img.complete && img.naturalWidth > 0) {
            backdropDirty = true;
          } else {
            return true;
          }
        } else {
          return true;
        }
      }

      if (!stagingCtx) return false;

      if (scope === 'main' && cfg.bgMode === 'image') {
        const img = document.querySelector<HTMLImageElement>('[data-tide-bg-layer="main"] img');
        if (img && img.complete && img.naturalWidth > 0) {
          drawCoverImage(stagingCtx, img, stagingCanvas.width, stagingCanvas.height);
          staticImgSrc = img.src;
          gl.activeTexture(gl.TEXTURE0);
          gl.bindTexture(gl.TEXTURE_2D, bgTex);
          gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, 1);
          gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, stagingCanvas);
          activeBlurTex = runBlurPasses(cfg.glassBlur);
          hasUploadedBackdrop = true;
          backdropDirty = false;
          return true;
        }
      }

      drawGradientBackdrop(stagingCtx, stagingCanvas.width, stagingCanvas.height, cfg.gradientId, cfg.night);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, bgTex);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, 1);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, stagingCanvas);
      activeBlurTex = runBlurPasses(cfg.glassBlur);
      hasUploadedBackdrop = true;
      // Keep backdropDirty=true while waiting for OceanCanvas's first painted frame so we swap to live ocean immediately
      backdropDirty = isOceanLive;
      return true;
    };

    // Dedicated per-panel ResizeObserver: re-aligns all quads in the SAME frame whenever any pill/card changes width/height
    // (e.g. "Đang đồng bộ..." -> "Đã đồng bộ", sidebar collapse, language/font change) without reallocating WebGL FBOs!
    const panelResizeObserver =
      typeof ResizeObserver !== 'undefined'
        ? new ResizeObserver(() => {
            if (disposed) return;
            rectDirty = true;
            renderFrame(performance.now());
          })
        : null;

    // Tier 1: Scan DOM for glass panels ONLY when DOM structure changes
    const scanGlassPanels = () => {
      const container: ParentNode =
        scope === 'relax'
          ? (document.querySelector('[data-tide-relax-root="true"]') ?? document)
          : document;
      const panels = container.querySelectorAll<HTMLElement>(
        '.glass-panel, .glass-panel-strong, .glass-sidebar'
      );

      const next: TrackedPanel[] = [];
      for (let i = 0; i < panels.length; i++) {
        const el = panels[i]!;
        if (scope === 'main' && el.closest('[data-tide-relax-root="true"]')) continue;
        if (
          el.classList.contains('glass-popover') ||
          el.closest('dialog, .glass-popover, [role="menu"], [role="dialog"], [role="status"]') ||
          el.parentElement?.closest('.glass-panel, .glass-panel-strong, .glass-sidebar')
        ) {
          continue;
        }
        const style = window.getComputedStyle(el);
        if (style.visibility === 'hidden' || style.display === 'none' || Number(style.opacity) === 0) {
          continue;
        }
        const parsedRadius = Number.parseFloat(style.borderTopLeftRadius) || 0;
        next.push({ el, parsedRadius });
      }
      trackedPanels = next;
      if (panelResizeObserver) {
        panelResizeObserver.disconnect();
        for (let i = 0; i < next.length; i++) {
          panelResizeObserver.observe(next[i]!.el);
        }
        if (scope === 'main') {
          const headerEl = document.querySelector('header');
          if (headerEl) panelResizeObserver.observe(headerEl);
        }
      }
      domDirty = false;
      rectDirty = true;
    };

    // Tier 2: Fast geometry update during scroll — ZERO querySelectorAll, ZERO getComputedStyle!
    const updatePanelRects = () => {
      const next: PanelQuad[] = [];
      for (let i = 0; i < trackedPanels.length; i++) {
        const item = trackedPanels[i]!;
        if (!item.el.isConnected) continue;
        const rect = item.el.getBoundingClientRect();
        if (rect.width < 10 || rect.height < 10) continue;
        if (rect.bottom < -pad || rect.top > vh + pad || rect.right < -pad || rect.left > vw + pad) {
          continue;
        }
        const maxR = Math.min(rect.width, rect.height) * 0.5;
        const radius = Math.min(item.parsedRadius, maxR);
        const zRadius = Math.max(8, Math.min(28, Math.min(rect.width, rect.height) * 0.32));
        const localLeft = rect.left - canvasLeft;
        const localTop = rect.top - canvasTop;
        next.push({
          cx: localLeft + rect.width * 0.5,
          cy: localTop + rect.height * 0.5,
          w: rect.width,
          h: rect.height,
          radius,
          zRadius,
        });
      }
      cachedQuads = next;
      rectDirty = false;
    };

    const renderFrame = (now: number) => {
      if (disposed || document.hidden) return;
      if (!domDirty) {
        for (let i = 0; i < trackedPanels.length; i++) {
          if (!trackedPanels[i]!.el.isConnected) {
            domDirty = true;
            break;
          }
        }
      }
      if (domDirty) {
        scanGlassPanels();
      }
      if (rectDirty) {
        updatePanelRects();
      }

      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.viewport(0, 0, canvas.width, canvas.height);
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);

      if (cachedQuads.length === 0) return;
      if (!refreshBackdropIfNeeded(now)) return;

      const cfg = configRef.current;

      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.viewport(0, 0, canvas.width, canvas.height);
      gl.enable(gl.BLEND);
      gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ONE, gl.ONE_MINUS_SRC_ALPHA);

      gl.useProgram(progGlass);
      gl.bindBuffer(gl.ARRAY_BUFFER, panelQuadBuf);
      gl.enableVertexAttribArray(glassPosLoc);
      gl.vertexAttribPointer(glassPosLoc, 2, gl.FLOAT, false, 0, 0);

      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, bgTex);
      gl.uniform1i(loc.bgTex, 0);

      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, activeBlurTex);
      gl.uniform1i(loc.blurTex, 1);

      gl.uniform2f(loc.res, vw, vh);

      const refrNorm = Math.max(0, Math.min(1, cfg.refractionStrength / 100));
      gl.uniform1f(loc.pad, pad);
      gl.uniform1f(loc.refract, 0.18 + refrNorm * 0.72);
      gl.uniform1f(loc.chroma, 0.015 + refrNorm * 0.05);
      gl.uniform1f(loc.edgeHL, cfg.night ? 0.22 : 0.36);
      gl.uniform1f(loc.spec, cfg.night ? 0.24 : 0.38);
      gl.uniform1f(loc.fresnel, cfg.night ? 0.65 : 0.8);
      gl.uniform1f(loc.distort, 0.0);
      gl.uniform1f(loc.alpha, 0.94);
      gl.uniform1f(loc.sat, cfg.night ? 0.16 : 0.18);
      gl.uniform1f(loc.tint, cfg.night ? 0.18 : 0.05);
      gl.uniform1f(loc.brightness, cfg.night ? 0.05 : 0.07);
      gl.uniform1f(loc.shadowAlpha, cfg.night ? 0.22 : 0.11);
      gl.uniform1f(loc.shadowSpread, 12.0);
      gl.uniform1f(loc.shadowOffY, 2.5);
      gl.uniform1f(loc.bevelMode, 0.0);

      for (let i = 0; i < cachedQuads.length; i++) {
        const p = cachedQuads[i]!;
        gl.uniform2f(loc.center, p.cx, p.cy);
        gl.uniform2f(loc.size, p.w, p.h);
        gl.uniform1f(loc.radius, p.radius);
        gl.uniform1f(loc.zRadius, p.zRadius);
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      }
    };

    const shouldRunLiveLoop = () => {
      const cfg = configRef.current;
      const reducedOs =
        typeof window.matchMedia === 'function' &&
        window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      const isOcean = scope === 'relax' || cfg.bgMode === 'ocean';
      return isOcean && cfg.motionEnabled && !reducedOs && !document.hidden;
    };

    const scheduleRender = () => {
      if (disposed || rafId !== null) return;
      rafId = window.requestAnimationFrame((now) => {
        rafId = null;
        renderFrame(now);
        if (shouldRunLiveLoop()) {
          startLoop();
        }
      });
    };

    const startLoop = () => {
      if (disposed || rafId !== null) return;
      const step = (now: number) => {
        if (disposed || document.hidden) {
          rafId = null;
          return;
        }
        // Only draw when layout/scroll/backdrop changed OR OceanCanvas painted a fresh frame (>=44ms)
        const needsOceanLookup = !cachedOceanCanvas || !cachedOceanCanvas.isConnected;
        const oceanFrame = needsOceanLookup
          ? -2
          : ((cachedOceanCanvas as HTMLCanvasElement & { __tideFrame?: number }).__tideFrame ?? 0);
        const oceanChanged = (needsOceanLookup || oceanFrame !== lastOceanFrame) && now - lastBackdropUploadTs >= 44;

        if (domDirty || rectDirty || backdropDirty || oceanChanged) {
          if (oceanChanged) rectDirty = true;
          renderFrame(now);
        }
        if (shouldRunLiveLoop()) {
          rafId = window.requestAnimationFrame(step);
        } else {
          rafId = null;
        }
      };
      rafId = window.requestAnimationFrame(step);
    };

    const isGlassBearingNode = (node: Node): boolean => {
      if (!(node instanceof HTMLElement)) return false;
      if (
        node.classList.contains('glass-panel') ||
        node.classList.contains('glass-panel-strong') ||
        node.classList.contains('glass-sidebar')
      ) {
        return true;
      }
      return Boolean(node.querySelector('.glass-panel, .glass-panel-strong, .glass-sidebar'));
    };

    const scheduleDomRescan = () => {
      if (disposed) return;
      domDirty = true;
      rectDirty = true;
      scheduleRender();
    };

    resizeBuffers();
    renderFrame(performance.now());
    if (shouldRunLiveLoop()) {
      startLoop();
    }

    const onResize = () => {
      resizeBuffers();
      domDirty = true;
      rectDirty = true;
      // Redraw synchronously right after buffer reallocation so resized WebGL buffer is never blank/black
      renderFrame(performance.now());
    };
    const onScroll = () => {
      // Ultra-cheap scroll path: only reposition cached panel quads on existing GPU blur texture
      rectDirty = true;
      scheduleRender();
    };
    const onVisibility = () => {
      if (document.hidden) {
        if (rafId !== null) {
          window.cancelAnimationFrame(rafId);
          rafId = null;
        }
      } else {
        backdropDirty = true;
        rectDirty = true;
        renderFrame(performance.now());
        if (shouldRunLiveLoop()) {
          startLoop();
        }
      }
    };
    const onContextLost = (e: Event) => {
      e.preventDefault();
      document.documentElement.setAttribute('data-liquid-webgl', 'fallback');
      if (rafId !== null) {
        window.cancelAnimationFrame(rafId);
        rafId = null;
      }
    };
    const onContextRestored = () => {
      if (!disposed) {
        setRestoreNonce((n) => n + 1);
      }
    };

    redrawRef.current = (backdropChanged: boolean) => {
      if (backdropChanged) {
        backdropDirty = true;
        lastOceanFrame = -1;
        cachedOceanCanvas = null;
      }
      domDirty = true;
      rectDirty = true;
      renderFrame(performance.now());
      if (shouldRunLiveLoop()) {
        startLoop();
      }
    };

    // Immediate next-frame DOM rescan when glass elements mount/unmount, AND rect refresh when content inside a tracked panel changes!
    const mutationObserver = new MutationObserver((records) => {
      let hasDisconnected = false;
      for (let i = 0; i < trackedPanels.length; i++) {
        if (!trackedPanels[i]!.el.isConnected) {
          hasDisconnected = true;
          break;
        }
      }
      if (hasDisconnected) {
        scheduleDomRescan();
        return;
      }
      let interiorChanged = false;
      for (let i = 0; i < records.length; i++) {
        const r = records[i]!;
        for (let j = 0; j < r.addedNodes.length; j++) {
          if (isGlassBearingNode(r.addedNodes[j]!)) {
            scheduleDomRescan();
            return;
          }
        }
        for (let j = 0; j < r.removedNodes.length; j++) {
          if (isGlassBearingNode(r.removedNodes[j]!)) {
            scheduleDomRescan();
            return;
          }
        }
        if (!interiorChanged && r.target instanceof HTMLElement) {
          if (r.target.closest('.glass-panel, .glass-panel-strong, .glass-sidebar, header')) {
            interiorChanged = true;
          }
        }
      }
      if (interiorChanged) {
        rectDirty = true;
        scheduleRender();
      }
    });
    mutationObserver.observe(document.body, {
      childList: true,
      subtree: true,
    });

    // Observe the fixed full-viewport canvas itself (not documentElement height) so content changes never reallocate WebGL FBOs
    const resizeObserver =
      typeof ResizeObserver !== 'undefined'
        ? new ResizeObserver(() => {
            resizeBuffers();
            rectDirty = true;
            renderFrame(performance.now());
          })
        : null;
    resizeObserver?.observe(canvas);

    const onPanelLayoutChanged = () => {
      domDirty = true;
      rectDirty = true;
      // Redraw synchronously when triggered from React useLayoutEffect on route/sidebar toggle (0 ghost frames!)
      renderFrame(performance.now());
    };
    const onLayoutSettled = (e: Event) => {
      const target = e.target;
      if (!(target instanceof HTMLElement)) return;
      // Ignore tiny button/link hover color transitions; only react to structural panel/sidebar transitions
      if (
        target.matches('.glass-panel, .glass-panel-strong, .glass-sidebar, aside, main') ||
        target.querySelector('.glass-panel, .glass-panel-strong, .glass-sidebar')
      ) {
        rectDirty = true;
        scheduleRender();
      }
    };

    window.addEventListener('resize', onResize, { passive: true });
    window.addEventListener('scroll', onScroll, { passive: true, capture: true });
    window.addEventListener('tide:panel-layout-changed', onPanelLayoutChanged);
    document.addEventListener('transitionend', onLayoutSettled, { passive: true, capture: true });
    document.addEventListener('animationend', onLayoutSettled, { passive: true, capture: true });
    document.addEventListener('visibilitychange', onVisibility);
    canvas.addEventListener('webglcontextlost', onContextLost);
    canvas.addEventListener('webglcontextrestored', onContextRestored);

    return () => {
      disposed = true;
      redrawRef.current = null;
      if (rafId !== null) {
        window.cancelAnimationFrame(rafId);
        rafId = null;
      }
      mutationObserver.disconnect();
      panelResizeObserver?.disconnect();
      resizeObserver?.disconnect();
      window.removeEventListener('resize', onResize);
      window.removeEventListener('scroll', onScroll, { capture: true });
      window.removeEventListener('tide:panel-layout-changed', onPanelLayoutChanged);
      document.removeEventListener('transitionend', onLayoutSettled, { capture: true });
      document.removeEventListener('animationend', onLayoutSettled, { capture: true });
      document.removeEventListener('visibilitychange', onVisibility);
      canvas.removeEventListener('webglcontextlost', onContextLost);
      canvas.removeEventListener('webglcontextrestored', onContextRestored);

      gl.deleteTexture(bgTex);
      gl.deleteTexture(blurTexA);
      gl.deleteTexture(blurTexB);
      gl.deleteFramebuffer(fboA);
      gl.deleteFramebuffer(fboB);
      gl.deleteBuffer(fullQuadBuf);
      gl.deleteBuffer(panelQuadBuf);
      gl.deleteProgram(progBlit);
      gl.deleteProgram(progBlur);
      gl.deleteProgram(progGlass);
    };
  }, [enabled, scope, restoreNonce]);

  if (!enabled) return null;

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      data-liquid-glass-canvas={scope}
      className={`fixed inset-0 w-full h-full pointer-events-none ${zClassName}`}
    />
  );
});
