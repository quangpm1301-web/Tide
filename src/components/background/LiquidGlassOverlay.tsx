import { useEffect, useRef } from 'react';
import { FS_BLIT, FS_BLUR, FS_GLASS, VS_GLASS, VS_QUAD } from '../../lib/liquidGlassShaders';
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

  // Subtle organic light caustics so Liquid Glass edges show tangible refraction even on static gradients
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

/**
 * Single-context global WebGL Liquid Glass overlay powered by @ybouane/liquidglass GLSL shaders.
 * Directly samples Tide's same-origin OceanCanvas, Gradient, or Local Wallpaper backdrop without
 * html-to-image lag or cross-origin canvas tainting, and renders biconvex refraction + chromatic
 * aberration + Fresnel + Blinn-Phong specular highlights behind every visible glass panel.
 */
export function LiquidGlassOverlay({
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
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const redrawRef = useRef<(() => void) | null>(null);
  const configRef = useRef({
    bgMode,
    gradientId,
    night,
    glassBlur,
    glassOpacity,
    refractionStrength,
    motionEnabled,
  });

  configRef.current = {
    bgMode,
    gradientId,
    night,
    glassBlur,
    glassOpacity,
    refractionStrength,
    motionEnabled,
  };

  // Trigger instant zero-flicker WebGL redraw whenever sliders/theme/background change
  useEffect(() => {
    redrawRef.current?.();
  }, [bgMode, gradientId, night, glassBlur, glassOpacity, refractionStrength, motionEnabled]);

  useEffect(() => {
    if (!enabled) {
      document.documentElement.removeAttribute('data-liquid-webgl');
      return;
    }

    const canvas = canvasRef.current;
    if (!canvas) return;

    const gl = canvas.getContext('webgl', {
      alpha: true,
      premultipliedAlpha: true,
      antialias: true,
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
      document.documentElement.setAttribute('data-liquid-webgl', 'fallback');
      return;
    }

    document.documentElement.setAttribute('data-liquid-webgl', 'active');

    // Fullscreen quad (-1..1) for blit/blur; unit quad (-0.5..0.5) for VS_GLASS panel quads
    const fullQuadBuf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, fullQuadBuf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);

    const panelQuadBuf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, panelQuadBuf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-0.5, -0.5, 0.5, -0.5, -0.5, 0.5, 0.5, 0.5]), gl.STATIC_DRAW);

    const bgTex = createLinearTexture(gl);
    const blurTexA = createLinearTexture(gl);
    const blurTexB = createLinearTexture(gl);
    const fboA = gl.createFramebuffer();
    const fboB = gl.createFramebuffer();

    if (!fullQuadBuf || !panelQuadBuf || !bgTex || !blurTexA || !blurTexB || !fboA || !fboB) {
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
    let dpr = 1;
    let blurW = 64;
    let blurH = 64;
    let buffersInitialized = false;
    let fboReady = false;
    let disposed = false;
    let rafId: number | null = null;
    let lastDrawTs = 0;
    let backdropDirty = true;
    let layoutDirty = true;
    let staticImgSrc = '';
    let cachedPanels: { cx: number; cy: number; w: number; h: number; radius: number; zRadius: number }[] = [];

    const resizeBuffers = () => {
      const cRect = canvas.getBoundingClientRect();
      vw = Math.max(1, Math.round(cRect.width || document.documentElement.clientWidth || window.innerWidth));
      vh = Math.max(1, Math.round(cRect.height || document.documentElement.clientHeight || window.innerHeight));
      dpr = Math.min(window.devicePixelRatio || 1, 1.5);
      const targetW = Math.round(vw * dpr);
      const targetH = Math.round(vh * dpr);
      if (buffersInitialized && canvas.width === targetW && canvas.height === targetH) return;
      canvas.width = targetW;
      canvas.height = targetH;

      blurW = Math.max(64, Math.floor(vw * 0.5));
      blurH = Math.max(64, Math.floor(vh * 0.5));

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
    };

    const uploadBackdropTexture = (): boolean => {
      const cfg = configRef.current;
      const isOceanLive = scope === 'relax' || cfg.bgMode === 'ocean';

      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, bgTex);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, 1);

      if (isOceanLive) {
        const selector =
          scope === 'relax'
            ? '[data-tide-relax-root="true"] canvas[aria-hidden="true"]'
            : '[data-tide-bg-layer="main"] canvas';
        const oceanCanvas = document.querySelector<HTMLCanvasElement>(selector);
        if (oceanCanvas && oceanCanvas.width > 0 && oceanCanvas.height > 0) {
          gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, oceanCanvas);
          return true;
        }
      }

      if (!stagingCtx) return false;

      if (scope === 'main' && cfg.bgMode === 'image') {
        const img = document.querySelector<HTMLImageElement>('[data-tide-bg-layer="main"] img');
        if (img && img.complete && img.naturalWidth > 0) {
          if (backdropDirty || staticImgSrc !== img.src) {
            drawCoverImage(stagingCtx, img, stagingCanvas.width, stagingCanvas.height);
            staticImgSrc = img.src;
            backdropDirty = false;
          }
          gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, stagingCanvas);
          return true;
        }
      }

      if (backdropDirty) {
        drawGradientBackdrop(stagingCtx, stagingCanvas.width, stagingCanvas.height, cfg.gradientId, cfg.night);
        backdropDirty = false;
      }
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, stagingCanvas);
      return true;
    };

    const runBlurPasses = (blurPx: number): WebGLTexture => {
      if (blurPx <= 0.5 || !fboReady) return bgTex;

      // Unbind TEXTURE1 first so blurTexB is never simultaneously sampled & rendered into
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

      const passes = blurPx >= 12 ? 2 : 1;
      const radiusFactor = Math.max(0.5, (blurPx / 10) * 1.15);

      let sourceTex: WebGLTexture = bgTex;
      for (let p = 0; p < passes; p++) {
        const step = radiusFactor * (p === 0 ? 1 : 1.45);
        // Horizontal pass -> fboA
        gl.bindFramebuffer(gl.FRAMEBUFFER, fboA);
        gl.bindTexture(gl.TEXTURE_2D, sourceTex);
        gl.uniform2f(blurDirLoc, step / blurW, 0);
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

        // Vertical pass -> fboB
        gl.bindFramebuffer(gl.FRAMEBUFFER, fboB);
        gl.bindTexture(gl.TEXTURE_2D, blurTexA);
        gl.uniform2f(blurDirLoc, 0, step / blurH);
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

        sourceTex = blurTexB;
      }

      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      return blurTexB;
    };

    const collectPanelGeometry = (canvasRect: DOMRect, pad: number) => {
      const container: ParentNode =
        scope === 'relax'
          ? (document.querySelector('[data-tide-relax-root="true"]') ?? document)
          : document;
      const panels = container.querySelectorAll<HTMLElement>(
        '.glass-panel, .glass-panel-strong, .glass-sidebar'
      );

      const next: typeof cachedPanels = [];
      for (let i = 0; i < panels.length; i++) {
        const el = panels[i]!;
        if (scope === 'main' && el.closest('[data-tide-relax-root="true"]')) continue;
        // Skip top-layer dialogs, floating popovers/menus/toasts, and nested glass inside another glass panel
        if (
          el.classList.contains('glass-popover') ||
          el.closest('dialog, .glass-popover, [role="menu"], [role="dialog"], [role="status"]') ||
          el.parentElement?.closest('.glass-panel, .glass-panel-strong, .glass-sidebar')
        ) {
          continue;
        }

        const rect = el.getBoundingClientRect();
        if (rect.width < 10 || rect.height < 10) continue;
        if (rect.bottom < -pad || rect.top > vh + pad || rect.right < -pad || rect.left > vw + pad) {
          continue;
        }

        const style = window.getComputedStyle(el);
        if (style.visibility === 'hidden' || style.display === 'none' || Number(style.opacity) === 0) {
          continue;
        }

        const parsedRadius = Number.parseFloat(style.borderTopLeftRadius) || 0;
        const maxR = Math.min(rect.width, rect.height) * 0.5;
        const radius = Math.min(parsedRadius, maxR);
        const zRadius = Math.max(8, Math.min(28, Math.min(rect.width, rect.height) * 0.32));

        const localLeft = rect.left - canvasRect.left;
        const localTop = rect.top - canvasRect.top;
        next.push({
          cx: localLeft + rect.width * 0.5,
          cy: localTop + rect.height * 0.5,
          w: rect.width,
          h: rect.height,
          radius,
          zRadius,
        });
      }
      cachedPanels = next;
      layoutDirty = false;
    };

    const renderFrame = () => {
      if (disposed || document.hidden) return;
      const canvasRect = canvas.getBoundingClientRect();
      const liveW = Math.max(1, Math.round(canvasRect.width));
      const liveH = Math.max(1, Math.round(canvasRect.height));
      if (liveW !== vw || liveH !== vh) {
        resizeBuffers();
        layoutDirty = true;
      }

      const pad = 16;
      if (layoutDirty) {
        collectPanelGeometry(canvasRect, pad);
      }

      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.viewport(0, 0, canvas.width, canvas.height);
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);

      if (cachedPanels.length === 0) return;
      if (!uploadBackdropTexture()) return;

      const cfg = configRef.current;
      const blurredTex = runBlurPasses(cfg.glassBlur);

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
      gl.bindTexture(gl.TEXTURE_2D, blurredTex);
      gl.uniform1i(loc.blurTex, 1);

      gl.uniform2f(loc.res, vw, vh);

      const refrNorm = Math.max(0, Math.min(1, cfg.refractionStrength / 100));
      gl.uniform1f(loc.pad, pad);
      gl.uniform1f(loc.refract, 0.18 + refrNorm * 0.72);
      gl.uniform1f(loc.chroma, 0.015 + refrNorm * 0.05);
      gl.uniform1f(loc.edgeHL, cfg.night ? 0.22 : 0.36);
      gl.uniform1f(loc.spec, cfg.night ? 0.24 : 0.38);
      gl.uniform1f(loc.fresnel, cfg.night ? 0.65 : 0.80);
      gl.uniform1f(loc.distort, 0.0);
      gl.uniform1f(loc.alpha, 0.94);
      gl.uniform1f(loc.sat, cfg.night ? 0.16 : 0.18);
      gl.uniform1f(loc.tint, cfg.night ? 0.18 : 0.05);
      gl.uniform1f(loc.brightness, cfg.night ? 0.05 : 0.07);
      gl.uniform1f(loc.shadowAlpha, cfg.night ? 0.22 : 0.11);
      gl.uniform1f(loc.shadowSpread, 12.0);
      gl.uniform1f(loc.shadowOffY, 2.5);
      gl.uniform1f(loc.bevelMode, 0.0);

      for (let i = 0; i < cachedPanels.length; i++) {
        const p = cachedPanels[i]!;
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

    const scheduleSingleRender = () => {
      layoutDirty = true;
      if (disposed || rafId !== null) return;
      rafId = window.requestAnimationFrame((now) => {
        rafId = null;
        lastDrawTs = now;
        renderFrame();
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
        // Throttle live ocean refraction to ~30fps (or immediate on layout change) so React route/tab transitions never stall
        if (layoutDirty || now - lastDrawTs >= 33) {
          lastDrawTs = now;
          renderFrame();
        }
        if (shouldRunLiveLoop()) {
          rafId = window.requestAnimationFrame(step);
        } else {
          rafId = null;
        }
      };
      rafId = window.requestAnimationFrame(step);
    };

    resizeBuffers();
    if (shouldRunLiveLoop()) {
      startLoop();
    } else {
      scheduleSingleRender();
    }

    const onResize = () => {
      resizeBuffers();
      scheduleSingleRender();
    };
    const onScroll = () => scheduleSingleRender();
    const onVisibility = () => {
      if (document.hidden) {
        if (rafId !== null) {
          window.cancelAnimationFrame(rafId);
          rafId = null;
        }
      } else {
        backdropDirty = true;
        if (shouldRunLiveLoop()) {
          startLoop();
        } else {
          scheduleSingleRender();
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

    redrawRef.current = () => {
      backdropDirty = true;
      layoutDirty = true;
      if (shouldRunLiveLoop()) {
        startLoop();
      } else {
        scheduleSingleRender();
      }
    };

    const onLayoutSettled = () => {
      layoutDirty = true;
      scheduleSingleRender();
    };

    const mutationObserver = new MutationObserver(() => {
      layoutDirty = true;
      scheduleSingleRender();
    });
    mutationObserver.observe(document.body, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ['class', 'data-theme', 'data-motion'],
    });

    const resizeObserver =
      typeof ResizeObserver !== 'undefined'
        ? new ResizeObserver(() => {
            resizeBuffers();
            layoutDirty = true;
            scheduleSingleRender();
          })
        : null;
    resizeObserver?.observe(document.documentElement);

    const onPanelLayoutChanged = () => {
      layoutDirty = true;
      scheduleSingleRender();
    };

    window.addEventListener('resize', onResize, { passive: true });
    window.addEventListener('scroll', onScroll, { passive: true, capture: true });
    window.addEventListener('tide:panel-layout-changed', onPanelLayoutChanged);
    document.addEventListener('transitionend', onLayoutSettled, { passive: true, capture: true });
    document.addEventListener('animationend', onLayoutSettled, { passive: true, capture: true });
    document.addEventListener('visibilitychange', onVisibility);
    canvas.addEventListener('webglcontextlost', onContextLost);

    return () => {
      disposed = true;
      redrawRef.current = null;
      if (rafId !== null) {
        window.cancelAnimationFrame(rafId);
        rafId = null;
      }
      mutationObserver.disconnect();
      resizeObserver?.disconnect();
      window.removeEventListener('resize', onResize);
      window.removeEventListener('scroll', onScroll, { capture: true });
      window.removeEventListener('tide:panel-layout-changed', onPanelLayoutChanged);
      document.removeEventListener('transitionend', onLayoutSettled, { capture: true });
      document.removeEventListener('animationend', onLayoutSettled, { capture: true });
      document.removeEventListener('visibilitychange', onVisibility);
      canvas.removeEventListener('webglcontextlost', onContextLost);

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
  }, [enabled, scope]);

  if (!enabled) return null;

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      data-liquid-glass-canvas={scope}
      className={`fixed inset-0 w-full h-full pointer-events-none ${zClassName}`}
    />
  );
}
