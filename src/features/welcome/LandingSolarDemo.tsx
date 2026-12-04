import { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowRight } from 'lucide-react';
import { useI18n } from '../../lib/i18n';
import type { Project, ProjectNode } from '../../types/models';
import { OrbitUniverseView } from '../projects/OrbitUniverseView';

interface LandingSolarDemoProps {
  motionEnabled: boolean;
  onOpenWorkspace: () => void;
}

const NOW_ISO = '2026-12-04T08:00:00.000Z';

function buildSampleData(isEn: boolean): { projects: Project[]; nodes: ProjectNode[] } {
  const projects: Project[] = [
    {
      id: 'demo-proj-1',
      title: isEn ? 'Product Launch' : 'Ra mắt sản phẩm',
      color: '#1d8a99',
      orbitAngle: 20,
      serverVersion: 0,
      commitSeq: 0,
      localRev: 1,
      lastOpId: null,
      deletedAt: null,
      deleteBatchId: null,
      updatedAt: NOW_ISO,
    },
    {
      id: 'demo-proj-2',
      title: isEn ? 'Reading & Study' : 'Học tập & Đọc sách',
      color: '#2563eb',
      orbitAngle: 120,
      serverVersion: 0,
      commitSeq: 0,
      localRev: 1,
      lastOpId: null,
      deletedAt: null,
      deleteBatchId: null,
      updatedAt: NOW_ISO,
    },
    {
      id: 'demo-proj-3',
      title: isEn ? 'Monthly Budget' : 'Kế hoạch chi tiêu',
      color: '#d97706',
      orbitAngle: 215,
      serverVersion: 0,
      commitSeq: 0,
      localRev: 1,
      lastOpId: null,
      deletedAt: null,
      deleteBatchId: null,
      updatedAt: NOW_ISO,
    },
    {
      id: 'demo-proj-4',
      title: isEn ? 'Coastal Trip' : 'Chuyến đi biển',
      color: '#10b981',
      orbitAngle: 310,
      serverVersion: 0,
      commitSeq: 0,
      localRev: 1,
      lastOpId: null,
      deletedAt: null,
      deleteBatchId: null,
      updatedAt: NOW_ISO,
    },
  ];

  const mkNode = (id: string, projectId: string, title: string, completed: boolean): ProjectNode => ({
    id,
    projectId,
    parentId: null,
    title,
    richNote: '',
    x: 240,
    y: 0,
    isTodo: true,
    completed,
    serverVersion: 0,
    commitSeq: 0,
    localRev: 1,
    lastOpId: null,
    deletedAt: null,
    deleteBatchId: null,
    updatedAt: NOW_ISO,
  });

  const nodes: ProjectNode[] = [
    mkNode('dn-1', 'demo-proj-1', isEn ? 'Finalize landing copy' : 'Chốt nội dung trang giới thiệu', true),
    mkNode('dn-2', 'demo-proj-1', isEn ? 'Review mobile 390×844' : 'Kiểm tra hiển thị mobile 390×844', true),
    mkNode('dn-3', 'demo-proj-1', isEn ? 'Publish release notes' : 'Đăng ghi chú phát hành', false),

    mkNode('dn-4', 'demo-proj-2', isEn ? 'Finish UI architecture notes' : 'Tóm tắt ghi chú thiết kế giao diện', true),
    mkNode('dn-5', 'demo-proj-2', isEn ? 'Practice 30m daily reading' : 'Đọc sách 30 phút mỗi tối', false),

    mkNode('dn-6', 'demo-proj-3', isEn ? 'Set food & bills limits' : 'Đặt hạn mức ăn uống & hóa đơn', true),
    mkNode('dn-7', 'demo-proj-3', isEn ? 'Review savings target' : 'Rà soát mục tiêu tiết kiệm', false),

    mkNode('dn-8', 'demo-proj-4', isEn ? 'Book seaside homestay' : 'Đặt phòng homestay ven biển', true),
    mkNode('dn-9', 'demo-proj-4', isEn ? 'Pack camera & playlist' : 'Chuẩn bị máy ảnh & playlist nhạc', false),
  ];

  return { projects, nodes };
}

export default function LandingSolarDemo({ motionEnabled, onOpenWorkspace }: LandingSolarDemoProps) {
  const { isEn, pick } = useI18n();
  const wrapperRef = useRef<HTMLDivElement>(null);
  const [inView, setInView] = useState(true);
  const [clickedProjectTitle, setClickedProjectTitle] = useState<string | null>(null);

  const { projects, nodes } = useMemo(() => buildSampleData(isEn), [isEn]);

  // Explicit stopping rule: automatically pause orbital rAF whenever scrolled out of viewport
  useEffect(() => {
    const el = wrapperRef.current;
    if (!el || typeof IntersectionObserver === 'undefined') return;
    const obs = new IntersectionObserver(
      ([entry]) => {
        setInView(entry ? entry.isIntersecting : true);
      },
      { threshold: 0.08 }
    );
    obs.observe(el);
    return () => obs.disconnect();
  }, []);

  return (
    <div ref={wrapperRef} className="space-y-3 tide-view-enter">
      <OrbitUniverseView
        projects={projects}
        projectNodes={nodes}
        motionEnabled={motionEnabled && inView}
        onOpenProject={(projectId) => {
          const found = projects.find((p) => p.id === projectId);
          setClickedProjectTitle(found?.title ?? null);
        }}
      />

      {clickedProjectTitle && (
        <div
          role="status"
          aria-live="polite"
          className="rounded-2xl px-4 py-3 glass-panel-strong flex flex-wrap items-center justify-between gap-3 text-[0.875rem]"
        >
          <span>
            {pick(
              `Đây là dữ liệu mẫu cho "${clickedProjectTitle}". Mở Tide để tạo dự án và vẽ sơ đồ nhánh của riêng bạn.`,
              `This is sample data for "${clickedProjectTitle}". Open Tide to create your own projects and mind-maps.`
            )}
          </span>
          <button
            type="button"
            onClick={onOpenWorkspace}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-[0.8125rem] font-semibold cursor-pointer shrink-0"
            style={{ background: 'var(--active-pill-bg)', color: 'var(--active-pill-ink)' }}
          >
            <span>{pick('Mở Tide', 'Open Tide')}</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>
      )}
    </div>
  );
}
