import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import {
  CalendarDays,
  Check,
  Compass,
  FolderKanban,
  MoreHorizontal,
  NotebookPen,
  Send,
  Settings,
  Trash2,
  Wallet,
  Waves,
  X,
} from 'lucide-react';
import type { TideDatabase } from '../../db/dexie';
import { createQuickNote } from '../../domain/notes';
import { handleMenuKeyDown } from '../../lib/a11y';
import {
  createSpring,
  isReducedMotionActive,
  snapSpring,
  stepSpring,
  type SpringChannel,
} from '../../lib/dockSpring';
import { useI18n } from '../../lib/i18n';
import { useAnimatedPresence } from '../../lib/useAnimatedPresence';
import { useUiStore, type NavSection } from '../../store/uiStore';
import type { DeviceSettings } from '../../types/models';
import { FeedbackIcon } from '../ui/FeedbackIcon';
import { TideLogo } from '../ui/TideLogo';

export { TideLogo };

interface SidebarProps {
  db: TideDatabase;
  deviceSettings: DeviceSettings;
  trashCount: number;
  hiddenForRelax?: boolean;
  onOpenWelcome?: () => void;
}

const MORE_MENU_ID = 'tide-dock-more-menu';
const MORE_TRIGGER_ID = 'tide-dock-more-trigger';
const DOCK_HIDE_DELAY_MS = 800;
const DOCK_ITEM_COUNT = 7;

function detectTouchDockMode(): boolean {
  if (typeof window === 'undefined') return false;
  const coarseOrNoHover = window.matchMedia?.('(hover: none), (pointer: coarse)').matches ?? false;
  return coarseOrNoHover || window.innerWidth < 768;
}

export function Sidebar({
  db,
  trashCount,
  hiddenForRelax = false,
  onOpenWelcome,
}: SidebarProps) {
  const {
    activeSection,
    setActiveSection,
    openSettings,
    mobileDrawerOpen,
    setMobileDrawerOpen,
    showNotice,
  } = useUiStore();
  const { pick } = useI18n();

  const [quickCapture, setQuickCapture] = useState('');
  const [moreOpen, setMoreOpen] = useState(false);
  const [dockOpen, setDockOpen] = useState(false);
  const [isTouchMode, setIsTouchMode] = useState<boolean>(detectTouchDockMode);

  const dockGroupRef = useRef<HTMLDivElement>(null);
  const dockBarRef = useRef<HTMLElement>(null);
  const floatTrackRef = useRef<HTMLDivElement>(null);
  const floatPillRef = useRef<HTMLDivElement>(null);
  const activePillRef = useRef<HTMLSpanElement>(null);
  const iconWrapRefs = useRef<(HTMLSpanElement | null)[]>(Array(DOCK_ITEM_COUNT).fill(null));
  const dockBtnRefs = useRef<Map<string, HTMLButtonElement>>(new Map());
  const moreTriggerRef = useRef<HTMLButtonElement>(null);
  const morePopoverRef = useRef<HTMLDivElement>(null);

  const openedByKeyboardRef = useRef(false);
  const lastInputModalityRef = useRef<'pointer' | 'keyboard'>('pointer');
  const pointerInDockRef = useRef(false);
  const pointerInMenuRef = useRef(false);
  const focusInDockRef = useRef(false);
  const touchPinnedRef = useRef(false);
  const moreOpenRef = useRef(false);
  const wasDockOpenRef = useRef(false);
  const hideTimerRef = useRef<number | null>(null);
  const tipExitTimerRef = useRef<number | null>(null);
  const sheenRafRef = useRef<number | null>(null);
  const springRafRef = useRef<number | null>(null);
  const springLastTsRef = useRef<number>(0);
  const activeInitRef = useRef(false);
  const lastBarWidthRef = useRef<number>(0);
  const syncActivePillRef = useRef<(instant?: boolean) => void>(() => {});
  const hoveredIdxRef = useRef<number | null>(null);
  const pressedIdxRef = useRef<number | null>(null);
  const springsRef = useRef<{
    tipX: SpringChannel;
    tipY: SpringChannel;
    tipScale: SpringChannel;
    activeX: SpringChannel;
    activeW: SpringChannel;
    activeH: SpringChannel;
    iconY: SpringChannel[];
    iconScale: SpringChannel[];
  } | null>(null);

  if (springsRef.current === null) {
    springsRef.current = {
      tipX: createSpring(0, 230, 15, 0.08),
      tipY: createSpring(-32, 300, 15, 0.06),
      tipScale: createSpring(0.84, 320, 15, 0.002),
      activeX: createSpring(0, 230, 15, 0.08),
      activeW: createSpring(46, 260, 18, 0.08),
      activeH: createSpring(46, 260, 18, 0.08),
      iconY: Array.from({ length: DOCK_ITEM_COUNT }, () => createSpring(0, 360, 14, 0.04)),
      iconScale: Array.from({ length: DOCK_ITEM_COUNT }, () => createSpring(1, 360, 14, 0.002)),
    };
  }

  const [tipState, setTipState] = useState<{
    open: boolean;
    index: number | null;
    label: string;
    prevLabel: string | null;
    dir: -1 | 0 | 1;
    seq: number;
  }>({
    open: false,
    index: null,
    label: '',
    prevLabel: null,
    dir: 0,
    seq: 0,
  });

  moreOpenRef.current = moreOpen;

  const mobileDrawer = useAnimatedPresence(mobileDrawerOpen, 175);
  const isMoreSectionActive = activeSection === 'projects' || activeSection === 'finance';
  const isDockVisible = !hiddenForRelax && (dockOpen || moreOpen);

  const primaryNav: { id: NavSection; label: string; icon: typeof CalendarDays }[] = [
    { id: 'planner', label: pick('Kế hoạch', 'Planner'), icon: CalendarDays },
    { id: 'quick-notes', label: pick('Ghi chú', 'Notes'), icon: NotebookPen },
    { id: 'relax', label: pick('Thư giãn', 'Relax'), icon: Waves },
  ];

  const moreNav: {
    id: NavSection;
    label: string;
    desc: string;
    icon: typeof FolderKanban;
  }[] = [
    {
      id: 'projects',
      label: pick('Dự án', 'Projects'),
      desc: pick('Quỹ đạo & sơ đồ nhánh', 'Orbit & mind-maps'),
      icon: FolderKanban,
    },
    {
      id: 'finance',
      label: pick('Tài chính', 'Finance'),
      desc: pick('Quỹ, thu chi & ngân sách', 'Funds & budgets'),
      icon: Wallet,
    },
  ];

  const clearHideTimer = useCallback(() => {
    if (hideTimerRef.current !== null) {
      window.clearTimeout(hideTimerRef.current);
      hideTimerRef.current = null;
    }
  }, []);

  const canAutoHideDock = useCallback(() => {
    return (
      !pointerInDockRef.current &&
      !pointerInMenuRef.current &&
      !focusInDockRef.current &&
      !touchPinnedRef.current &&
      !moreOpenRef.current
    );
  }, []);

  const scheduleHideDock = useCallback(
    (delayMs = DOCK_HIDE_DELAY_MS) => {
      clearHideTimer();
      if (!canAutoHideDock()) return;
      hideTimerRef.current = window.setTimeout(() => {
        hideTimerRef.current = null;
        if (canAutoHideDock()) {
          setDockOpen(false);
        }
      }, delayMs);
    },
    [clearHideTimer, canAutoHideDock]
  );

  const revealDockNow = useCallback(() => {
    clearHideTimer();
    setDockOpen(true);
  }, [clearHideTimer]);

  const closeMorePopover = useCallback((opts?: { restoreFocus?: boolean }) => {
    const pop = morePopoverRef.current;
    if (pop && pop.matches(':popover-open')) {
      try {
        pop.hidePopover();
      } catch {
        setMoreOpen(false);
      }
    } else {
      setMoreOpen(false);
    }
    if (opts?.restoreFocus) {
      lastInputModalityRef.current = 'keyboard';
      focusInDockRef.current = true;
      moreTriggerRef.current?.focus();
    }
  }, []);

  // Track pointer capability & viewport width so touch devices / narrow viewports get the grabber handle
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const mq = window.matchMedia?.('(hover: none), (pointer: coarse)');
    const sync = () => setIsTouchMode(detectTouchDockMode());
    sync();
    window.addEventListener('resize', sync, { passive: true });
    mq?.addEventListener('change', sync);
    return () => {
      window.removeEventListener('resize', sync);
      mq?.removeEventListener('change', sync);
    };
  }, []);

  // Clean up any pending timer or rAF on unmount (MUST null refs for React StrictMode double-mount!)
  useEffect(() => {
    return () => {
      clearHideTimer();
      if (tipExitTimerRef.current !== null) {
        window.clearTimeout(tipExitTimerRef.current);
        tipExitTimerRef.current = null;
      }
      if (sheenRafRef.current !== null) {
        window.cancelAnimationFrame(sheenRafRef.current);
        sheenRafRef.current = null;
      }
      if (springRafRef.current !== null) {
        window.cancelAnimationFrame(springRafRef.current);
        springRafRef.current = null;
      }
    };
  }, [clearHideTimer]);

  const activeDockKey = isMoreSectionActive
    ? 'more'
    : activeSection === 'planner' ||
        activeSection === 'quick-notes' ||
        activeSection === 'relax' ||
        activeSection === 'trash' ||
        activeSection === 'feedback'
      ? activeSection
      : null;

  const setDockBtnRef = useCallback((key: string, el: HTMLButtonElement | null) => {
    if (el) dockBtnRefs.current.set(key, el);
    else dockBtnRefs.current.delete(key);
  }, []);

  const applySpringTransforms = useCallback((reduced: boolean) => {
    const sp = springsRef.current;
    if (!sp) return;

    if (floatTrackRef.current) {
      floatTrackRef.current.style.transform = `translate3d(${sp.tipX.value.toFixed(2)}px, 0, 0)`;
    }
    if (floatPillRef.current) {
      const tilt = reduced ? 0 : Math.max(-7, Math.min(7, sp.tipX.velocity * 0.014));
      floatPillRef.current.style.transform = `translate3d(-50%, ${sp.tipY.value.toFixed(2)}px, 0) scale(${sp.tipScale.value.toFixed(4)}) rotate(${tilt.toFixed(2)}deg)`;
    }
    if (activePillRef.current) {
      const stretchX = reduced
        ? 1
        : 1 + Math.min(0.22, Math.abs(sp.activeX.velocity) * 0.00038);
      const squashY = 1 / Math.sqrt(stretchX);
      activePillRef.current.style.width = `${sp.activeW.value.toFixed(2)}px`;
      activePillRef.current.style.height = `${sp.activeH.value.toFixed(2)}px`;
      activePillRef.current.style.transform = `translate3d(${sp.activeX.value.toFixed(2)}px, -50%, 0) scaleX(${stretchX.toFixed(4)}) scaleY(${squashY.toFixed(4)})`;
    }
    for (let i = 0; i < DOCK_ITEM_COUNT; i++) {
      const el = iconWrapRefs.current[i];
      if (!el) continue;
      if (reduced) {
        el.style.transform = 'translate3d(0, 0, 0) scale(1)';
      } else {
        const y = sp.iconY[i]!.value;
        const sc = sp.iconScale[i]!.value;
        el.style.transform = `translate3d(0, ${y.toFixed(2)}px, 0) scale(${sc.toFixed(4)})`;
      }
    }
  }, []);

  const kickSpringLoop = useCallback(() => {
    const sp = springsRef.current;
    if (!sp) return;

    if (isReducedMotionActive()) {
      snapSpring(sp.tipX, sp.tipX.target);
      snapSpring(sp.tipY, sp.tipY.target);
      snapSpring(sp.tipScale, sp.tipScale.target);
      snapSpring(sp.activeX, sp.activeX.target);
      snapSpring(sp.activeW, sp.activeW.target);
      snapSpring(sp.activeH, sp.activeH.target);
      for (let i = 0; i < DOCK_ITEM_COUNT; i++) {
        snapSpring(sp.iconY[i]!, 0);
        snapSpring(sp.iconScale[i]!, 1);
      }
      applySpringTransforms(true);
      return;
    }

    if (springRafRef.current !== null) return;
    springLastTsRef.current = performance.now();

    const tick = (now: number) => {
      const dtSec = (now - springLastTsRef.current) / 1000;
      springLastTsRef.current = now;
      const cur = springsRef.current;
      if (!cur) {
        springRafRef.current = null;
        return;
      }

      let moving = false;
      moving = stepSpring(cur.tipX, dtSec) || moving;
      moving = stepSpring(cur.tipY, dtSec) || moving;
      moving = stepSpring(cur.tipScale, dtSec) || moving;
      moving = stepSpring(cur.activeX, dtSec) || moving;
      moving = stepSpring(cur.activeW, dtSec) || moving;
      moving = stepSpring(cur.activeH, dtSec) || moving;
      for (let i = 0; i < DOCK_ITEM_COUNT; i++) {
        moving = stepSpring(cur.iconY[i]!, dtSec) || moving;
        moving = stepSpring(cur.iconScale[i]!, dtSec) || moving;
      }

      applySpringTransforms(false);

      if (moving) {
        springRafRef.current = window.requestAnimationFrame(tick);
      } else {
        springRafRef.current = null;
      }
    };

    springRafRef.current = window.requestAnimationFrame(tick);
  }, [applySpringTransforms]);

  const updateIconWaveTargets = useCallback(
    (hoveredIdx: number | null, pressedIdx: number | null = pressedIdxRef.current) => {
      const sp = springsRef.current;
      if (!sp) return;
      for (let i = 0; i < DOCK_ITEM_COUNT; i++) {
        if (pressedIdx === i) {
          sp.iconY[i]!.target = 0;
          sp.iconScale[i]!.target = 0.88;
          continue;
        }
        const dist = hoveredIdx === null ? 99 : Math.abs(i - hoveredIdx);
        sp.iconY[i]!.target = dist === 0 ? -2.5 : dist === 1 ? -1 : 0;
        sp.iconScale[i]!.target = dist === 0 ? 1.15 : dist === 1 ? 1.05 : 1;
      }
      kickSpringLoop();
    },
    [kickSpringLoop]
  );

  const handleDockItemPressDown = useCallback(
    (index: number) => {
      pressedIdxRef.current = index;
      updateIconWaveTargets(hoveredIdxRef.current, index);
    },
    [updateIconWaveTargets]
  );

  const handleDockItemPressRelease = useCallback(
    (index: number) => {
      const wasPressed = pressedIdxRef.current === index;
      pressedIdxRef.current = null;
      const sp = springsRef.current;
      if (wasPressed && sp && !isReducedMotionActive()) {
        sp.iconScale[index]!.velocity += 1.8;
        sp.iconY[index]!.velocity -= 18;
      }
      updateIconWaveTargets(hoveredIdxRef.current, null);
    },
    [updateIconWaveTargets]
  );

  const syncActivePill = useCallback(
    (instant = false) => {
      const bar = dockBarRef.current;
      const sp = springsRef.current;
      if (!bar || !sp || !activeDockKey) return;
      const btn = dockBtnRefs.current.get(activeDockKey);
      if (!btn) return;
      const barRect = bar.getBoundingClientRect();
      const btnRect = btn.getBoundingClientRect();
      if (btnRect.width === 0) return;
      const targetX = btnRect.left - barRect.left;
      const targetW = btnRect.width;
      const targetH = btnRect.height;

      if (instant || !activeInitRef.current) {
        activeInitRef.current = true;
        snapSpring(sp.activeX, targetX);
        snapSpring(sp.activeW, targetW);
        snapSpring(sp.activeH, targetH);
        applySpringTransforms(isReducedMotionActive());
      } else {
        sp.activeX.target = targetX;
        sp.activeW.target = targetW;
        sp.activeH.target = targetH;
        kickSpringLoop();
      }
    },
    [activeDockKey, applySpringTransforms, kickSpringLoop]
  );

  syncActivePillRef.current = syncActivePill;

  useLayoutEffect(() => {
    syncActivePill(false);
  }, [syncActivePill, isTouchMode]);

  useEffect(() => {
    const bar = dockBarRef.current;
    const onResize = () => syncActivePillRef.current(true);
    window.addEventListener('resize', onResize, { passive: true });
    const ro =
      typeof ResizeObserver !== 'undefined' && bar
        ? new ResizeObserver((entries) => {
            const width = Math.round(entries[0]?.contentRect.width ?? 0);
            if (width > 0 && width !== lastBarWidthRef.current) {
              lastBarWidthRef.current = width;
              syncActivePillRef.current(true);
            }
          })
        : null;
    if (ro && bar) ro.observe(bar);
    return () => {
      window.removeEventListener('resize', onResize);
      ro?.disconnect();
    };
  }, []);

  const clearFloatingTip = useCallback(() => {
    if (tipExitTimerRef.current !== null) {
      window.clearTimeout(tipExitTimerRef.current);
      tipExitTimerRef.current = null;
    }
    hoveredIdxRef.current = null;
    pressedIdxRef.current = null;
    const sp = springsRef.current;
    if (sp) {
      sp.tipY.target = -34;
      sp.tipScale.target = 0.84;
    }
    updateIconWaveTargets(null, null);
    setTipState((prev) =>
      prev.open || prev.index !== null
        ? { ...prev, open: false, index: null, prevLabel: null, dir: 0 }
        : prev
    );
  }, [updateIconWaveTargets]);

  // Hide floating label pill immediately whenever "Thêm" popover opens or dock hides
  useEffect(() => {
    if (moreOpen || !isDockVisible) {
      clearFloatingTip();
      dockBarRef.current?.style.setProperty('--dock-sheen-opacity', '0');
    }
  }, [moreOpen, isDockVisible, clearFloatingTip]);

  const activateFloatingTip = useCallback(
    (index: number, label: string, btnEl: HTMLButtonElement | null) => {
      if (moreOpenRef.current) return;
      const bar = dockBarRef.current;
      const sp = springsRef.current;
      const prevHovered = hoveredIdxRef.current;
      hoveredIdxRef.current = index;
      updateIconWaveTargets(index, pressedIdxRef.current);

      if (bar && btnEl && sp) {
        const barRect = bar.getBoundingClientRect();
        const btnRect = btnEl.getBoundingClientRect();
        const centerX = btnRect.left - barRect.left + btnRect.width / 2;
        if (prevHovered === null) {
          snapSpring(sp.tipX, centerX);
          snapSpring(sp.tipY, -32);
          snapSpring(sp.tipScale, 0.82);
          sp.tipY.target = -56;
          sp.tipScale.target = 1;
        } else {
          sp.tipX.target = centerX;
          sp.tipY.target = -56;
          sp.tipScale.target = 1;
          if (prevHovered !== index) {
            sp.tipScale.velocity += 2.4;
          }
        }
        kickSpringLoop();
      }

      if (tipExitTimerRef.current !== null) {
        window.clearTimeout(tipExitTimerRef.current);
        tipExitTimerRef.current = null;
      }

      setTipState((prev) => {
        if (prev.open && prev.index === index && prev.label === label) return prev;
        const wasOpen = prev.open && prev.index !== null;
        const dir: -1 | 0 | 1 =
          wasOpen && prev.index !== null && prev.index !== index
            ? index > prev.index
              ? 1
              : -1
            : 0;
        return {
          open: true,
          index,
          label,
          prevLabel: wasOpen && prev.label !== label ? prev.label : null,
          dir,
          seq: prev.seq + 1,
        };
      });

      tipExitTimerRef.current = window.setTimeout(() => {
        tipExitTimerRef.current = null;
        setTipState((prev) => (prev.prevLabel ? { ...prev, prevLabel: null } : prev));
      }, 215);
    },
    [kickSpringLoop, updateIconWaveTargets]
  );

  const handleDockBarPointerMove = useCallback((e: React.PointerEvent<HTMLElement>) => {
    if (e.pointerType === 'touch') return;
    const clientX = e.clientX;
    if (sheenRafRef.current !== null) return;
    sheenRafRef.current = window.requestAnimationFrame(() => {
      sheenRafRef.current = null;
      const bar = dockBarRef.current;
      if (!bar) return;
      const rect = bar.getBoundingClientRect();
      const x = Math.max(0, Math.min(rect.width, clientX - rect.left));
      bar.style.setProperty('--dock-sheen-x', `${x.toFixed(1)}px`);
      bar.style.setProperty('--dock-sheen-opacity', '1');
    });
  }, []);

  const handleDockBarPointerLeave = useCallback(
    (e: React.PointerEvent<HTMLElement>) => {
      if (e.pointerType === 'touch') return;
      if (sheenRafRef.current !== null) {
        window.cancelAnimationFrame(sheenRafRef.current);
        sheenRafRef.current = null;
      }
      dockBarRef.current?.style.setProperty('--dock-sheen-opacity', '0');
      clearFloatingTip();
    },
    [clearFloatingTip]
  );

  // Distinguish keyboard Tab/arrow navigation from pointer clicks so clicking a dock icon
  // with a mouse doesn't keep the dock pinned open after the pointer moves away.
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (
        e.key === 'Tab' ||
        e.key === 'Escape' ||
        e.key === 'Enter' ||
        e.key === ' ' ||
        e.key.startsWith('Arrow')
      ) {
        lastInputModalityRef.current = 'keyboard';
      }
    };
    const onPointerDown = () => {
      lastInputModalityRef.current = 'pointer';
    };
    document.addEventListener('keydown', onKeyDown, true);
    document.addEventListener('pointerdown', onPointerDown, true);
    return () => {
      document.removeEventListener('keydown', onKeyDown, true);
      document.removeEventListener('pointerdown', onPointerDown, true);
    };
  }, []);

  // While the dock is actively sliding down (190ms hide transition on desktop), allow the
  // pointer returning anywhere over the dock footprint to cancel the hide immediately without
  // keeping pointer-events active while hidden.
  useEffect(() => {
    const wasOpen = wasDockOpenRef.current;
    wasDockOpenRef.current = dockOpen;
    if (!wasOpen || dockOpen || isTouchMode || hiddenForRelax) return;

    const onPointerMove = (e: PointerEvent) => {
      if (e.pointerType === 'touch') return;
      const group = dockGroupRef.current;
      if (!group) return;
      const rect = group.getBoundingClientRect();
      if (
        e.clientX >= rect.left &&
        e.clientX <= rect.right &&
        e.clientY >= rect.top &&
        e.clientY <= window.innerHeight
      ) {
        pointerInDockRef.current = true;
        revealDockNow();
      }
    };

    window.addEventListener('pointermove', onPointerMove, { passive: true });
    const cleanupTimer = window.setTimeout(() => {
      window.removeEventListener('pointermove', onPointerMove);
    }, 220);

    return () => {
      window.clearTimeout(cleanupTimer);
      window.removeEventListener('pointermove', onPointerMove);
    };
  }, [dockOpen, isTouchMode, hiddenForRelax, revealDockNow]);

  // If pointer exits the entire browser window cleanly, allow auto-hide timer to run
  useEffect(() => {
    const onDocLeave = () => {
      pointerInDockRef.current = false;
      pointerInMenuRef.current = false;
      scheduleHideDock(DOCK_HIDE_DELAY_MS);
    };
    document.documentElement.addEventListener('mouseleave', onDocLeave);
    return () => document.documentElement.removeEventListener('mouseleave', onDocLeave);
  }, [scheduleHideDock]);

  // Touch tap-outside closes dock ONLY when the "Thêm" menu is NOT open
  useEffect(() => {
    if (!isTouchMode || !dockOpen) return;
    const onPointerDown = (e: PointerEvent) => {
      const target = e.target;
      if (!(target instanceof Node)) return;
      if (moreOpenRef.current) return;
      if (dockGroupRef.current?.contains(target)) return;
      if (morePopoverRef.current?.contains(target)) return;
      touchPinnedRef.current = false;
      pointerInDockRef.current = false;
      focusInDockRef.current = false;
      clearHideTimer();
      setDockOpen(false);
    };
    document.addEventListener('pointerdown', onPointerDown);
    return () => document.removeEventListener('pointerdown', onPointerDown);
  }, [isTouchMode, dockOpen, clearHideTimer]);

  // Fallback viewport positioning when CSS Anchor Positioning (position-area) is unavailable
  const positionMoreFallback = useCallback(() => {
    const pop = morePopoverRef.current;
    const trigger = moreTriggerRef.current;
    if (!pop || !trigger) return;
    const supportsAnchor =
      typeof CSS !== 'undefined' &&
      typeof CSS.supports === 'function' &&
      CSS.supports('position-area', 'block-start');
    if (supportsAnchor) {
      pop.style.left = '';
      pop.style.top = '';
      return;
    }

    const tRect = trigger.getBoundingClientRect();
    const mRect = pop.getBoundingClientRect();
    const margin = 12;
    const rawLeft = tRect.left + tRect.width / 2 - mRect.width / 2;
    const left = Math.max(margin, Math.min(rawLeft, window.innerWidth - mRect.width - margin));
    const top = Math.max(margin, tRect.top - mRect.height - 18);
    pop.style.left = `${Math.round(left)}px`;
    pop.style.top = `${Math.round(top)}px`;
  }, []);

  // Synchronize React `moreOpen` state + keyboard focus entry + auto-hide lock with native Popover API `toggle`
  useEffect(() => {
    const pop = morePopoverRef.current;
    if (!pop) return;

    const onToggle = (e: Event) => {
      const te = e as ToggleEvent;
      const nextOpen = te.newState === 'open';
      moreOpenRef.current = nextOpen;
      setMoreOpen(nextOpen);

      if (nextOpen) {
        clearHideTimer();
        setDockOpen(true);
        positionMoreFallback();
        if (openedByKeyboardRef.current) {
          openedByKeyboardRef.current = false;
          window.requestAnimationFrame(() => {
            const activeItem = pop.querySelector<HTMLElement>('[aria-current="page"]');
            const firstItem = pop.querySelector<HTMLElement>('[role="menuitem"]');
            (activeItem ?? firstItem)?.focus();
          });
        }
      } else {
        openedByKeyboardRef.current = false;
        pointerInMenuRef.current = false;
        // After menu closes, schedule auto-hide only if pointer & focus are no longer on the dock
        window.requestAnimationFrame(() => {
          scheduleHideDock(DOCK_HIDE_DELAY_MS);
        });
      }
    };

    pop.addEventListener('toggle', onToggle);
    return () => pop.removeEventListener('toggle', onToggle);
  }, [positionMoreFallback, clearHideTimer, scheduleHideDock]);

  // Keep fallback coordinates clamped on resize & guarantee Escape restores focus to "Thêm"
  useEffect(() => {
    if (!moreOpen) return;
    const onEscape = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        closeMorePopover({ restoreFocus: true });
      }
    };
    window.addEventListener('resize', positionMoreFallback, { passive: true });
    document.addEventListener('keydown', onEscape);
    return () => {
      window.removeEventListener('resize', positionMoreFallback);
      document.removeEventListener('keydown', onEscape);
    };
  }, [moreOpen, positionMoreFallback, closeMorePopover]);

  // Hide dock & "Thêm" cleanly when entering Relax sanctuary or opening mobile drawer
  useEffect(() => {
    if (hiddenForRelax || mobileDrawerOpen) {
      closeMorePopover();
      clearHideTimer();
      pointerInDockRef.current = false;
      pointerInMenuRef.current = false;
      focusInDockRef.current = false;
      touchPinnedRef.current = false;
      setDockOpen(false);
    }
    window.dispatchEvent(new Event('tide:panel-layout-changed'));
  }, [hiddenForRelax, mobileDrawerOpen, closeMorePopover, clearHideTimer]);

  // Mobile drawer Escape listener
  useEffect(() => {
    if (!mobileDrawerOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMobileDrawerOpen(false);
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [mobileDrawerOpen, setMobileDrawerOpen]);

  const handleDockAreaPointerEnter = (e: React.PointerEvent<HTMLElement>) => {
    if (e.pointerType === 'touch') return;
    pointerInDockRef.current = true;
    revealDockNow();
  };

  const handleDockAreaPointerLeave = (e: React.PointerEvent<HTMLElement>) => {
    if (e.pointerType === 'touch') return;
    const next = e.relatedTarget;
    if (next instanceof Node && (dockGroupRef.current?.contains(next) || morePopoverRef.current?.contains(next))) {
      return;
    }
    pointerInDockRef.current = false;
    scheduleHideDock(DOCK_HIDE_DELAY_MS);
  };

  const handleMenuPointerEnter = (e: React.PointerEvent<HTMLElement>) => {
    if (e.pointerType === 'touch') return;
    pointerInMenuRef.current = true;
    clearHideTimer();
  };

  const handleMenuPointerLeave = (e: React.PointerEvent<HTMLElement>) => {
    if (e.pointerType === 'touch') return;
    const next = e.relatedTarget;
    if (next instanceof Node && (dockGroupRef.current?.contains(next) || morePopoverRef.current?.contains(next))) {
      return;
    }
    pointerInMenuRef.current = false;
    scheduleHideDock(DOCK_HIDE_DELAY_MS);
  };

  const handleDockFocusCapture = (e: React.FocusEvent<HTMLElement>) => {
    const target = e.target as HTMLElement | null;
    const isKeyboardFocus =
      lastInputModalityRef.current === 'keyboard' ||
      Boolean(target?.matches?.(':focus-visible'));
    if (isKeyboardFocus) {
      focusInDockRef.current = true;
      revealDockNow();
    }
  };

  const handleDockBlurCapture = (e: React.FocusEvent<HTMLElement>) => {
    const next = e.relatedTarget;
    if (next instanceof Node && (dockGroupRef.current?.contains(next) || morePopoverRef.current?.contains(next))) {
      return;
    }
    focusInDockRef.current = false;
    // Slight beat lets focus settle before auto-hiding (and respects moreOpen / pointerInDock)
    scheduleHideDock(pointerInDockRef.current ? DOCK_HIDE_DELAY_MS : 180);
  };

  const handleDockKeyDown = (e: React.KeyboardEvent<HTMLElement>) => {
    if (e.key === 'Escape' && !moreOpenRef.current) {
      e.preventDefault();
      focusInDockRef.current = false;
      touchPinnedRef.current = false;
      clearHideTimer();
      if (document.activeElement instanceof HTMLElement && dockGroupRef.current?.contains(document.activeElement)) {
        document.activeElement.blur();
      }
      setDockOpen(false);
    }
  };

  const handleTouchGrabberOpen = () => {
    touchPinnedRef.current = true;
    revealDockNow();
  };

  const dismissAfterTouchAction = () => {
    if (isTouchMode) {
      touchPinnedRef.current = false;
      focusInDockRef.current = false;
      pointerInDockRef.current = false;
      clearHideTimer();
      setDockOpen(false);
    }
  };

  const handleMobileCapture = async () => {
    const trimmed = quickCapture.trim();
    if (!trimmed) return;
    try {
      await createQuickNote(db, trimmed);
      setQuickCapture('');
      showNotice('success', pick('Đã lưu vào Ghi chú (cột Ý tưởng).', 'Saved to Notes (Ideas column).'));
    } catch (err) {
      showNotice('error', err instanceof Error ? err.message : pick('Không thể lưu ghi chú.', 'Could not save note.'));
    }
  };

  const handleSelectSecondary = (id: NavSection) => {
    setActiveSection(id);
    closeMorePopover();
    dismissAfterTouchAction();
  };

  const handleMoreTriggerKeyDown = (e: React.KeyboardEvent<HTMLButtonElement>) => {
    if (e.key === 'Enter' || e.key === ' ') {
      if (!moreOpen) {
        openedByKeyboardRef.current = true;
      }
      return;
    }
    if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
      e.preventDefault();
      const pop = morePopoverRef.current;
      if (!pop) return;
      if (!pop.matches(':popover-open')) {
        openedByKeyboardRef.current = true;
        try {
          pop.showPopover();
        } catch {
          setMoreOpen(true);
        }
      } else {
        const items = [...pop.querySelectorAll<HTMLElement>('[role="menuitem"]')];
        const target = e.key === 'ArrowUp' ? items[items.length - 1] : items[0];
        target?.focus();
      }
    } else if (e.key === 'Escape' && moreOpen) {
      e.preventDefault();
      e.stopPropagation();
      closeMorePopover({ restoreFocus: true });
    }
  };

  const handleMorePopoverKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      closeMorePopover({ restoreFocus: true });
      return;
    }
    if (e.key === 'Tab') {
      closeMorePopover();
      focusInDockRef.current = false;
      return;
    }
    handleMenuKeyDown(e);
  };

  const renderMobileDrawerContent = () => (
    <div className="flex flex-col h-full px-4 py-4 overflow-y-auto">
      <div className="flex items-center justify-between px-1.5 mb-5">
        <a
          href="/welcome"
          onClick={(e) => {
            if (onOpenWelcome && !e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey) {
              e.preventDefault();
              setMobileDrawerOpen(false);
              onOpenWelcome();
            }
          }}
          aria-label={pick('Quay lại trang giới thiệu Tide', 'Back to Tide welcome page')}
          title={pick('Quay lại trang giới thiệu Tide', 'Back to Tide welcome page')}
          className="rounded-xl hover:opacity-85 transition-opacity"
        >
          <TideLogo />
        </a>
        <button
          type="button"
          autoFocus
          onClick={() => setMobileDrawerOpen(false)}
          aria-label={pick('Đóng menu', 'Close menu')}
          className="p-2 rounded-full hover:bg-black/8 dark:hover:bg-white/10 cursor-pointer"
        >
          <X className="w-5 h-5" />
        </button>
      </div>

      {/* Primary 3 Spaces */}
      <div
        className="px-3 mb-2 text-[0.75rem] font-semibold tracking-[0.12em] uppercase"
        style={{ color: 'var(--muted)' }}
      >
        {pick('Không gian', 'Workspace')}
      </div>

      <nav aria-label={pick('Điều hướng chính', 'Primary navigation')} className="space-y-1.5">
        {primaryNav.map((item) => {
          const Icon = item.icon;
          const active = activeSection === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setActiveSection(item.id)}
              aria-current={active ? 'page' : undefined}
              className={`w-full flex items-center gap-3.5 px-3.5 py-3 rounded-2xl text-[1.0625rem] leading-snug transition-colors cursor-pointer active:scale-[0.985] ${
                active ? 'shadow-sm font-[650]' : 'font-semibold opacity-90 hover:bg-black/[0.05] dark:hover:bg-white/[0.08]'
              }`}
              style={
                active
                  ? { background: 'var(--active-pill-bg)', color: 'var(--active-pill-ink)' }
                  : undefined
              }
            >
              <Icon className="w-[21px] h-[21px] shrink-0" strokeWidth={2} />
              <span className="truncate flex-1 text-left">{item.label}</span>
            </button>
          );
        })}

        {/* "Thêm" Entry — always expanded directly in the mobile drawer for easy tapping */}
        <div className="pt-2.5">
          <div
            className="flex items-center justify-between px-3 mb-1.5 text-[0.75rem] font-semibold tracking-[0.12em] uppercase"
            style={{ color: isMoreSectionActive ? 'var(--accent-teal)' : 'var(--muted)' }}
          >
            <span className="inline-flex items-center gap-1.5">
              <MoreHorizontal className="w-3.5 h-3.5" aria-hidden="true" />
              {pick('Thêm', 'More')}
            </span>
          </div>
          <div
            className="space-y-1 pl-1.5 border-l-2 ml-3"
            style={{ borderColor: isMoreSectionActive ? 'var(--accent-teal)' : 'var(--line)' }}
          >
            {moreNav.map((item) => {
              const Icon = item.icon;
              const active = activeSection === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveSection(item.id)}
                  aria-current={active ? 'page' : undefined}
                  className={`w-full flex items-center gap-3.5 px-3 py-2.5 rounded-2xl text-[1.02rem] leading-snug transition-colors cursor-pointer active:scale-[0.985] ${
                    active
                      ? 'shadow-sm font-[650]'
                      : 'font-semibold opacity-90 hover:bg-black/[0.05] dark:hover:bg-white/[0.08]'
                  }`}
                  style={
                    active
                      ? { background: 'var(--active-pill-bg)', color: 'var(--active-pill-ink)' }
                      : undefined
                  }
                >
                  <Icon className="w-[20px] h-[20px] shrink-0" strokeWidth={2} />
                  <span className="truncate flex-1 text-left">{item.label}</span>
                </button>
              );
            })}
          </div>
        </div>
      </nav>

      <div className="my-3.5 border-t" style={{ borderColor: 'var(--line)' }} />

      {/* Mobile Utilities */}
      <nav aria-label={pick('Tiện ích', 'Utilities')} className="space-y-1">
        <button
          type="button"
          onClick={() => setActiveSection('trash')}
          aria-current={activeSection === 'trash' ? 'page' : undefined}
          className={`w-full flex items-center gap-3.5 px-3.5 py-2.5 rounded-2xl text-[1rem] leading-snug transition-colors cursor-pointer active:scale-[0.985] ${
            activeSection === 'trash'
              ? 'shadow-sm font-[650]'
              : 'font-semibold opacity-90 hover:bg-black/[0.05] dark:hover:bg-white/[0.08]'
          }`}
          style={
            activeSection === 'trash'
              ? { background: 'var(--active-pill-bg)', color: 'var(--active-pill-ink)' }
              : undefined
          }
        >
          <Trash2 className="w-5 h-5 shrink-0" strokeWidth={2} />
          <span className="flex-1 text-left truncate">{pick('Thùng rác', 'Trash')}</span>
          {trashCount > 0 && (
            <span
              className={`tabular-nums text-[0.8125rem] font-semibold px-2.5 py-0.5 rounded-full ${
                activeSection === 'trash'
                  ? 'bg-white/22 dark:bg-black/18'
                  : 'bg-black/10 dark:bg-white/15'
              }`}
            >
              {trashCount}
            </span>
          )}
        </button>

        <button
          type="button"
          onClick={() => setActiveSection('feedback')}
          aria-current={activeSection === 'feedback' ? 'page' : undefined}
          className={`w-full flex items-center gap-3.5 px-3.5 py-2.5 rounded-2xl text-[1rem] leading-snug transition-colors cursor-pointer active:scale-[0.985] ${
            activeSection === 'feedback'
              ? 'shadow-sm font-[650]'
              : 'font-semibold opacity-90 hover:bg-black/[0.05] dark:hover:bg-white/[0.08]'
          }`}
          style={
            activeSection === 'feedback'
              ? { background: 'var(--active-pill-bg)', color: 'var(--active-pill-ink)' }
              : undefined
          }
        >
          <FeedbackIcon className="w-5 h-5 shrink-0" strokeWidth={2} />
          <span className="flex-1 text-left truncate">{pick('Góp ý', 'Feedback')}</span>
        </button>

        <button
          type="button"
          onClick={() => openSettings('appearance')}
          className="w-full flex items-center gap-3.5 px-3.5 py-2.5 rounded-2xl text-[1rem] leading-snug font-semibold transition-colors cursor-pointer active:scale-[0.985] opacity-90 hover:bg-black/[0.05] dark:hover:bg-white/[0.08]"
        >
          <Settings className="w-5 h-5 shrink-0" strokeWidth={2} />
          <span className="flex-1 text-left truncate">{pick('Cài đặt', 'Settings')}</span>
        </button>

        <a
          href="/welcome"
          onClick={(e) => {
            if (onOpenWelcome && !e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey) {
              e.preventDefault();
              setMobileDrawerOpen(false);
              onOpenWelcome();
            }
          }}
          className="w-full flex items-center gap-3.5 px-3.5 py-2.5 rounded-2xl text-[1rem] leading-snug font-semibold transition-colors cursor-pointer active:scale-[0.985] opacity-90 hover:bg-black/[0.05] dark:hover:bg-white/[0.08]"
        >
          <Compass
            className="w-5 h-5 shrink-0"
            style={{ color: 'var(--accent-teal)' }}
            strokeWidth={2}
          />
          <span className="flex-1 text-left truncate">{pick('Giới thiệu', 'Welcome')}</span>
        </a>
      </nav>

      {/* Mobile Quick Capture */}
      <div className="mt-auto pt-3.5">
        <div
          className="rounded-2xl p-3 border space-y-2 tide-focus-shell"
          style={{ borderColor: 'var(--line)', background: 'var(--soft)' }}
        >
          <div className="flex items-center justify-between px-0.5">
            <label
              htmlFor="quick-capture-mobile"
              className="text-[0.8125rem] font-semibold"
              style={{ color: 'var(--ink)' }}
            >
              {pick('Ghi nhanh', 'Quick capture')}
            </label>
            {quickCapture.trim() && (
              <button
                type="button"
                onClick={() => void handleMobileCapture()}
                aria-label={pick('Lưu ghi nhanh vào cột Ý tưởng', 'Save quick note to Ideas column')}
                className="inline-flex items-center gap-1 text-[0.8125rem] font-semibold px-2.5 py-0.5 rounded-full cursor-pointer"
                style={{ background: 'var(--active-pill-bg)', color: 'var(--active-pill-ink)' }}
              >
                <Send className="w-3 h-3" />
                {pick('Lưu', 'Save')}
              </button>
            )}
          </div>
          <textarea
            id="quick-capture-mobile"
            rows={2}
            value={quickCapture}
            onChange={(e) => setQuickCapture(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                e.preventDefault();
                void handleMobileCapture();
              }
            }}
            placeholder={pick('Gõ ý tưởng ở đây...', 'Jot a thought here...')}
            className="w-full text-[0.9375rem] bg-transparent outline-none resize-none leading-snug tide-bare-input"
          />
          <div className="text-[0.75rem] leading-snug" style={{ color: 'var(--muted)' }}>
            {pick('Nhấn Enter để lưu vào cột Ý tưởng', 'Press Enter to save to Ideas')}
          </div>
        </div>
      </div>
    </div>
  );

  return (
    <>
      {/* Touch / Mobile Grabber Handle (centered at bottom above safe-area when dock is hidden) */}
      {!hiddenForRelax && !mobileDrawerOpen && isTouchMode && (
        <div
          className={`fixed inset-x-0 bottom-0 z-[44] flex justify-center pointer-events-none tide-dock-grabber-wrap ${
            isDockVisible ? 'opacity-0 translate-y-2' : 'opacity-100 translate-y-0'
          }`}
          style={{ paddingBottom: 'max(8px, env(safe-area-inset-bottom))' }}
        >
          <button
            type="button"
            data-dock-grabber="true"
            aria-label={pick('Mở thanh điều hướng Tide', 'Open Tide navigation dock')}
            aria-expanded={isDockVisible}
            tabIndex={isDockVisible ? -1 : 0}
            onClick={handleTouchGrabberOpen}
            className={`${
              isDockVisible ? 'pointer-events-none' : 'pointer-events-auto'
            } min-w-[92px] h-[28px] rounded-full flex items-center justify-center cursor-pointer active:scale-95 transition-transform`}
          >
            <span aria-hidden="true" className="w-12 h-[5px] rounded-full tide-dock-grabber-pill" />
          </button>
        </div>
      )}

      {/* Auto-Hiding Centered Floating Icon-Only Bottom Dock */}
      <div
        aria-hidden={hiddenForRelax}
        inert={hiddenForRelax}
        className="fixed inset-x-0 bottom-0 z-[45] flex justify-center pointer-events-none"
      >
        <div
          ref={dockGroupRef}
          data-dock-group="true"
          onPointerEnter={handleDockAreaPointerEnter}
          onPointerLeave={handleDockAreaPointerLeave}
          onFocusCapture={handleDockFocusCapture}
          onBlurCapture={handleDockBlurCapture}
          onKeyDown={handleDockKeyDown}
          className="relative flex flex-col items-center pointer-events-none"
        >
          {/* Desktop thin bottom-center hotzone (20px tall, exact dock width; bottom corners never trigger) */}
          {!hiddenForRelax && !isTouchMode && (
            <div
              data-dock-hotzone="true"
              aria-hidden="true"
              className="pointer-events-auto absolute bottom-0 inset-x-1 h-[20px] z-[1]"
            />
          )}

          {/* Animated Dock + Continuous Bottom Hover Bridge (0px..dock top) — pointer-events-none when hidden so it never blocks clicks/scroll */}
          <div
            data-dock-shell="true"
            data-dock-visible={isDockVisible ? 'true' : 'false'}
            className={`relative z-[2] px-2 pt-1.5 tide-dock-shell ${
              isDockVisible ? 'pointer-events-auto' : 'pointer-events-none'
            }`}
            style={{
              paddingBottom: 'max(16px, calc(env(safe-area-inset-bottom) + 10px))',
            }}
          >
            <aside
              ref={dockBarRef}
              aria-label={pick('Thanh điều hướng Tide', 'Tide navigation dock')}
              data-tide-nav-dock="true"
              onPointerMove={handleDockBarPointerMove}
              onPointerLeave={handleDockBarPointerLeave}
              className="relative inline-flex items-center gap-1 sm:gap-1.5 px-2 sm:px-2.5 py-1.5 sm:py-2 rounded-[22px] sm:rounded-[24px] glass-dock max-w-[calc(100vw-24px)]"
            >
              {/* VengeanceUI-style Gliding Floating Label Pill with Real rAF Spring Physics + Velocity Tilt */}
              {!isTouchMode && (
                <div
                  ref={floatTrackRef}
                  aria-hidden="true"
                  data-dock-float-track="true"
                  className="tide-dock-float-track"
                >
                  <div
                    ref={floatPillRef}
                    data-dock-float-pill="true"
                    data-tip-open={tipState.open && isDockVisible && !moreOpen ? 'true' : 'false'}
                    className="tide-dock-float-pill"
                  >
                    <div className="tide-dock-float-pill-inner">
                      <div className="tide-dock-tip-stage">
                        {tipState.prevLabel && tipState.dir !== 0 && (
                          <span
                            key={`out-${tipState.seq}`}
                            data-dir={String(tipState.dir)}
                            className="tide-dock-tip-label tide-dock-tip-out"
                          >
                            {tipState.prevLabel}
                          </span>
                        )}
                        {tipState.label && (
                          <span
                            key={`in-${tipState.seq}`}
                            data-dir={String(tipState.dir)}
                            className="tide-dock-tip-label tide-dock-tip-in"
                          >
                            {tipState.label}
                          </span>
                        )}
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {/* GPU-Composited Elastic Spring Active Capsule behind the active dock icon */}
              <span
                ref={activePillRef}
                aria-hidden="true"
                data-dock-active-pill="true"
                data-active-visible={activeDockKey ? 'true' : 'false'}
                className="tide-dock-active-pill"
              />

              {/* Primary 3 Spaces: Icon-only (Kế hoạch, Ghi chú, Thư giãn) */}
              <nav
                aria-label={pick('Điều hướng chính', 'Primary navigation')}
                className="relative z-[1] flex items-center gap-1 sm:gap-1.5"
              >
                {primaryNav.map((item, idx) => {
                  const Icon = item.icon;
                  const active = activeSection === item.id;
                  return (
                    <button
                      key={item.id}
                      ref={(el) => setDockBtnRef(item.id, el)}
                      type="button"
                      onPointerEnter={(e) => {
                        if (e.pointerType !== 'touch') activateFloatingTip(idx, item.label, e.currentTarget);
                      }}
                      onPointerDown={() => handleDockItemPressDown(idx)}
                      onPointerUp={() => handleDockItemPressRelease(idx)}
                      onPointerCancel={() => handleDockItemPressRelease(idx)}
                      onFocus={(e) => {
                        if (e.currentTarget.matches(':focus-visible')) {
                          activateFloatingTip(idx, item.label, e.currentTarget);
                        }
                      }}
                      onClick={() => {
                        closeMorePopover();
                        setActiveSection(item.id);
                        dismissAfterTouchAction();
                      }}
                      aria-label={item.label}
                      aria-current={active ? 'page' : undefined}
                      data-dock-item={item.id}
                      data-active={active ? 'true' : 'false'}
                      className="tide-dock-btn group w-10 h-10 sm:w-[46px] sm:h-[46px] rounded-[14px] sm:rounded-[16px] flex items-center justify-center cursor-pointer"
                    >
                      <span
                        ref={(el) => {
                          iconWrapRefs.current[idx] = el;
                        }}
                        className="tide-dock-icon-wrap"
                        aria-hidden="true"
                      >
                        <Icon
                          className="w-[20px] h-[20px] sm:w-[21px] sm:h-[21px] shrink-0"
                          strokeWidth={active ? 2.15 : 1.85}
                        />
                      </span>
                    </button>
                  );
                })}
              </nav>

              <div
                className="relative z-[1] w-px h-6 sm:h-7 mx-0.5 shrink-0"
                style={{ background: 'var(--line)' }}
                aria-hidden="true"
              />

              {/* "Thêm" Trigger (Icon-only) — opens popover upward centered above button */}
              <button
                id={MORE_TRIGGER_ID}
                ref={(el) => {
                  moreTriggerRef.current = el;
                  setDockBtnRef('more', el);
                }}
                type="button"
                popoverTarget={MORE_MENU_ID}
                popoverTargetAction="toggle"
                onPointerEnter={(e) => {
                  if (e.pointerType !== 'touch') activateFloatingTip(3, pick('Thêm', 'More'), e.currentTarget);
                }}
                onPointerDown={() => handleDockItemPressDown(3)}
                onPointerUp={() => handleDockItemPressRelease(3)}
                onPointerCancel={() => handleDockItemPressRelease(3)}
                onFocus={(e) => {
                  if (e.currentTarget.matches(':focus-visible')) {
                    activateFloatingTip(3, pick('Thêm', 'More'), e.currentTarget);
                  }
                }}
                onKeyDown={handleMoreTriggerKeyDown}
                aria-label={pick('Thêm: Dự án và Tài chính', 'More: Projects and Finance')}
                aria-haspopup="menu"
                aria-expanded={moreOpen}
                aria-controls={MORE_MENU_ID}
                data-dock-more-trigger="true"
                data-more-active={isMoreSectionActive ? 'true' : 'false'}
                data-active={isMoreSectionActive ? 'true' : 'false'}
                className={`tide-more-trigger tide-dock-btn group w-10 h-10 sm:w-[46px] sm:h-[46px] rounded-[14px] sm:rounded-[16px] flex items-center justify-center cursor-pointer ${
                  !isMoreSectionActive && moreOpen ? '!opacity-100 bg-black/[0.09] dark:bg-white/[0.15]' : ''
                }`}
              >
                <span
                  ref={(el) => {
                    iconWrapRefs.current[3] = el;
                  }}
                  className="tide-dock-icon-wrap"
                  aria-hidden="true"
                >
                  <MoreHorizontal
                    className="w-[20px] h-[20px] sm:w-[21px] sm:h-[21px] shrink-0"
                    strokeWidth={isMoreSectionActive || moreOpen ? 2.2 : 1.9}
                  />
                </span>
              </button>

              {/* Native Top-Layer Popover Menu immediately after trigger (opens upward above "Thêm") */}
              <div
                id={MORE_MENU_ID}
                ref={morePopoverRef}
                popover="auto"
                role="menu"
                aria-labelledby={MORE_TRIGGER_ID}
                data-dock-more-menu="true"
                onPointerEnter={handleMenuPointerEnter}
                onPointerLeave={handleMenuPointerLeave}
                onKeyDown={handleMorePopoverKeyDown}
                className="tide-more-popover glass-popover rounded-[22px] w-[244px] shadow-2xl"
              >
                <div className="p-2 space-y-1">
                  <div
                    className="px-3 pt-1 pb-1.5 text-[0.7rem] font-semibold tracking-[0.11em] uppercase"
                    style={{ color: 'var(--muted)' }}
                  >
                    {pick('Không gian khác', 'More spaces')}
                  </div>
                  {moreNav.map((item) => {
                    const Icon = item.icon;
                    const active = activeSection === item.id;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        role="menuitem"
                        aria-current={active ? 'page' : undefined}
                        data-more-item={item.id}
                        onClick={() => handleSelectSecondary(item.id)}
                        className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-[14px] text-left transition-colors cursor-pointer ${
                          active
                            ? 'shadow-xs'
                            : 'hover:bg-black/[0.06] dark:hover:bg-white/[0.10]'
                        }`}
                        style={
                          active
                            ? { background: 'var(--active-pill-bg)', color: 'var(--active-pill-ink)' }
                            : undefined
                        }
                      >
                        <span
                          className="w-8 h-8 rounded-[11px] flex items-center justify-center shrink-0"
                          style={
                            active
                              ? { background: 'color-mix(in srgb, currentColor 14%, transparent)' }
                              : { background: 'var(--soft)' }
                          }
                        >
                          <Icon className="w-[18px] h-[18px]" strokeWidth={2} aria-hidden="true" />
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="block text-[0.9375rem] font-semibold leading-tight whitespace-nowrap">
                            {item.label}
                          </span>
                          <span
                            className="block text-[0.75rem] leading-tight mt-0.5 truncate"
                            style={{ opacity: active ? 0.78 : 0.72 }}
                          >
                            {item.desc}
                          </span>
                        </span>
                        {active && (
                          <Check className="w-4 h-4 shrink-0" strokeWidth={2.4} aria-hidden="true" />
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div
                className="relative z-[1] w-px h-6 sm:h-7 mx-0.5 shrink-0"
                style={{ background: 'var(--line)' }}
                aria-hidden="true"
              />

              {/* Compact Utility Icons: Thùng rác, Góp ý, Cài đặt */}
              <nav
                aria-label={pick('Tiện ích', 'Utilities')}
                className="relative z-[1] flex items-center gap-0.5 sm:gap-1"
              >
                <button
                  ref={(el) => setDockBtnRef('trash', el)}
                  type="button"
                  onPointerEnter={(e) => {
                    if (e.pointerType !== 'touch') {
                      activateFloatingTip(
                        4,
                        trashCount > 0
                          ? pick(`Thùng rác (${trashCount})`, `Trash (${trashCount})`)
                          : pick('Thùng rác', 'Trash'),
                        e.currentTarget
                      );
                    }
                  }}
                  onPointerDown={() => handleDockItemPressDown(4)}
                  onPointerUp={() => handleDockItemPressRelease(4)}
                  onPointerCancel={() => handleDockItemPressRelease(4)}
                  onFocus={(e) => {
                    if (e.currentTarget.matches(':focus-visible')) {
                      activateFloatingTip(
                        4,
                        trashCount > 0
                          ? pick(`Thùng rác (${trashCount})`, `Trash (${trashCount})`)
                          : pick('Thùng rác', 'Trash'),
                        e.currentTarget
                      );
                    }
                  }}
                  onClick={() => {
                    closeMorePopover();
                    setActiveSection('trash');
                    dismissAfterTouchAction();
                  }}
                  aria-current={activeSection === 'trash' ? 'page' : undefined}
                  aria-label={
                    trashCount > 0
                      ? pick(`Thùng rác (${trashCount})`, `Trash (${trashCount})`)
                      : pick('Thùng rác', 'Trash')
                  }
                  data-dock-item="trash"
                  data-active={activeSection === 'trash' ? 'true' : 'false'}
                  className="tide-dock-btn group w-[38px] h-[38px] sm:w-[44px] sm:h-[44px] rounded-[13px] sm:rounded-[15px] flex items-center justify-center cursor-pointer"
                >
                  <span
                    ref={(el) => {
                      iconWrapRefs.current[4] = el;
                    }}
                    className="tide-dock-icon-wrap"
                    aria-hidden="true"
                  >
                    <Trash2 className="w-[18px] h-[18px] sm:w-[19px] sm:h-[19px]" strokeWidth={1.9} />
                  </span>
                  {trashCount > 0 && (
                    <span
                      aria-hidden="true"
                      className="pointer-events-none absolute -top-0.5 -right-0.5 z-[2] min-w-[16px] h-[16px] px-1 rounded-full text-[10px] font-bold leading-none flex items-center justify-center tabular-nums"
                      style={
                        activeSection === 'trash'
                          ? {
                              background: 'var(--active-pill-ink)',
                              color: 'var(--active-pill-bg)',
                              boxShadow: '0 0 0 2px var(--active-pill-bg)',
                            }
                          : {
                              background: 'var(--active-pill-bg)',
                              color: 'var(--active-pill-ink)',
                              boxShadow: '0 0 0 1.5px var(--paper)',
                            }
                      }
                    >
                      {trashCount > 99 ? '99+' : trashCount}
                    </span>
                  )}
                </button>

                <button
                  ref={(el) => setDockBtnRef('feedback', el)}
                  type="button"
                  onPointerEnter={(e) => {
                    if (e.pointerType !== 'touch') {
                      activateFloatingTip(5, pick('Góp ý', 'Feedback'), e.currentTarget);
                    }
                  }}
                  onPointerDown={() => handleDockItemPressDown(5)}
                  onPointerUp={() => handleDockItemPressRelease(5)}
                  onPointerCancel={() => handleDockItemPressRelease(5)}
                  onFocus={(e) => {
                    if (e.currentTarget.matches(':focus-visible')) {
                      activateFloatingTip(5, pick('Góp ý', 'Feedback'), e.currentTarget);
                    }
                  }}
                  onClick={() => {
                    closeMorePopover();
                    setActiveSection('feedback');
                    dismissAfterTouchAction();
                  }}
                  aria-current={activeSection === 'feedback' ? 'page' : undefined}
                  aria-label={pick('Góp ý công khai', 'Public Feedback')}
                  data-dock-item="feedback"
                  data-active={activeSection === 'feedback' ? 'true' : 'false'}
                  className="tide-dock-btn group w-[38px] h-[38px] sm:w-[44px] sm:h-[44px] rounded-[13px] sm:rounded-[15px] flex items-center justify-center cursor-pointer"
                >
                  <span
                    ref={(el) => {
                      iconWrapRefs.current[5] = el;
                    }}
                    className="tide-dock-icon-wrap"
                    aria-hidden="true"
                  >
                    <FeedbackIcon
                      className="w-[18px] h-[18px] sm:w-[19px] sm:h-[19px]"
                      strokeWidth={activeSection === 'feedback' ? 2.15 : 1.9}
                    />
                  </span>
                </button>

                <button
                  ref={(el) => setDockBtnRef('settings', el)}
                  type="button"
                  onPointerEnter={(e) => {
                    if (e.pointerType !== 'touch') {
                      activateFloatingTip(6, pick('Cài đặt', 'Settings'), e.currentTarget);
                    }
                  }}
                  onPointerDown={() => handleDockItemPressDown(6)}
                  onPointerUp={() => handleDockItemPressRelease(6)}
                  onPointerCancel={() => handleDockItemPressRelease(6)}
                  onFocus={(e) => {
                    if (e.currentTarget.matches(':focus-visible')) {
                      activateFloatingTip(6, pick('Cài đặt', 'Settings'), e.currentTarget);
                    }
                  }}
                  onClick={() => {
                    closeMorePopover();
                    openSettings('appearance');
                    dismissAfterTouchAction();
                  }}
                  aria-label={pick('Cài đặt', 'Settings')}
                  data-dock-utility="settings"
                  data-active="false"
                  className="tide-dock-btn group w-[38px] h-[38px] sm:w-[44px] sm:h-[44px] rounded-[13px] sm:rounded-[15px] flex items-center justify-center cursor-pointer"
                >
                  <span
                    ref={(el) => {
                      iconWrapRefs.current[6] = el;
                    }}
                    className="tide-dock-icon-wrap"
                    aria-hidden="true"
                  >
                    <Settings className="w-[18px] h-[18px] sm:w-[19px] sm:h-[19px]" strokeWidth={1.9} />
                  </span>
                </button>
              </nav>
            </aside>
          </div>
        </div>
      </div>

      {/* Mobile Sliding Off-Canvas Drawer (< 768px) */}
      {mobileDrawer.mounted && (
        <div
          id="tide-mobile-drawer"
          role="dialog"
          aria-modal="true"
          aria-label="Menu Tide"
          className={`fixed inset-0 z-50 md:hidden flex ${mobileDrawer.closing ? 'pointer-events-none' : ''}`}
        >
          <div
            data-closing={mobileDrawer.closing ? 'true' : undefined}
            className="fixed inset-0 bg-black/45 backdrop-blur-[3px] tide-drawer-backdrop"
            onClick={() => setMobileDrawerOpen(false)}
            aria-hidden="true"
          />
          <aside
            data-closing={mobileDrawer.closing ? 'true' : undefined}
            onKeyDown={(e) => {
              if (e.key !== 'Tab') return;
              const focusables = e.currentTarget.querySelectorAll<HTMLElement>(
                'a[href], button:not([disabled]), textarea:not([disabled]), input:not([disabled]), [tabindex]:not([tabindex="-1"])'
              );
              if (focusables.length === 0) return;
              const first = focusables[0]!;
              const last = focusables[focusables.length - 1]!;
              if (e.shiftKey && document.activeElement === first) {
                e.preventDefault();
                last.focus();
              } else if (!e.shiftKey && document.activeElement === last) {
                e.preventDefault();
                first.focus();
              }
            }}
            className="relative z-10 w-[288px] max-w-[84vw] h-full glass-popover tide-drawer-panel shadow-2xl"
          >
            {renderMobileDrawerContent()}
          </aside>
        </div>
      )}
    </>
  );
}
