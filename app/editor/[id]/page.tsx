'use client';

import { AnimatePresence, motion } from 'framer-motion';
import {
  ArrowLeft,
  BookHeart,
  Check,
  ClipboardCheck,
  Copy,
  Eye,
  FileText,
  History,
  Image,
  Link as LinkIcon,
  ListOrdered,
  Loader2,
  Lock,
  MoreVertical,
  Music,
  Palette,
  Redo2,
  Save,
  Settings,
  Share2,
  Sticker,
  Undo2,
  X,
} from 'lucide-react';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useParams, useRouter, useSearchParams } from 'next/navigation';

import { BackgroundPicker } from '@/components/editor/custom/background-picker';
import { Button } from '@/components/ui/button';
import { EditorSettingsDialog } from '@/components/editor/editor-settings-dialog';
import { ElementPanel } from '@/components/editor/custom/element-panel';
import { GalleryUploader } from '@/components/editor/gallery-uploader';
import { IntroStylePicker } from '@/components/editor/custom/intro-style-picker';
import { InvitationPreview } from '@/components/editor/invitation-preview';
import Link from 'next/link';
import { Logo } from '@/components/logo';
import { MusicControls } from '@/components/editor/music-controls';
import { PrivacySettingsForm } from '@/components/editor/privacy-settings-form';
import { RSVPSettingsForm } from '@/components/editor/rsvp-settings-form';
import { SectionReorderList } from '@/components/editor/custom/section-reorder-list';
import { ShareSettingsForm } from '@/components/editor/share-settings-form';
import { StoryEditor } from '@/components/editor/story-editor';
import { TemplateSelector } from '@/components/editor/template-selector';
import { VersionHistoryDialog } from '@/components/editor/version-history-dialog';
import { WeddingInfoForm } from '@/components/editor/wedding-info-form';
import { auth } from '@/lib/firebase';
import { cn } from '@/lib/utils';
import { createNewInvitation } from '@/lib/invitation-service';
import { defaultCustomLayout, nextZIndex } from '@/lib/types';
import { templateConfig } from '@/lib/preview-style';
import { toast } from 'sonner';
import { useAuth } from '@/hooks/use-auth';
import { useEditorState } from '@/hooks/use-editor-state';
import { useIsMobile } from '@/hooks/use-mobile';

function SaveStatus({ lastSaved }: { lastSaved: Date | null }) {
  return (
    <div className="flex items-center gap-1 text-sm text-muted-foreground">
      {lastSaved && <Check className="h-4 w-4 text-green-500" />}
      <span>{lastSaved ? `${lastSaved.toLocaleTimeString()} 저장됨` : ''}</span>
    </div>
  );
}

export default function EditorPage() {
  const params = useParams();
  const router = useRouter();
  const searchParams = useSearchParams();
  const rawId = params.id as string;
  const startCustom = searchParams.get('start') === 'custom';

  const { user, loading: authLoading } = useAuth();
  const [invitationId, setInvitationId] = useState<string>(rawId === 'new' ? '' : rawId);
  const [isCreating, setIsCreating] = useState(rawId === 'new');
  const hasCreatedRef = useRef(false);

  // Create new invitation doc and redirect to its ID (딱 한 번만 생성되도록 ref로 막는다)
  useEffect(() => {
    if (rawId !== 'new' || authLoading || hasCreatedRef.current) return;
    if (!user) {
      router.push('/login');
      return;
    }
    hasCreatedRef.current = true;
    createNewInvitation(user.uid).then((newId) => {
      setInvitationId(newId);
      setIsCreating(false);
      router.replace(`/editor/${newId}`);
    });
  }, [rawId, authLoading, user, router]);

  const isMobile = useIsMobile();
  const [mobileTab, setMobileTab] = useState<'edit' | 'preview' | 'templates'>('edit');
  const [activeSection, setActiveSection] = useState(startCustom ? 'elements' : 'template');
  const [selectedElementIds, setSelectedElementIds] = useState<string[]>([]);
  const [canvasSize, setCanvasSize] = useState({ width: 0, height: 0 });
  const [introReplayKey, setIntroReplayKey] = useState(0);
  const [publishedUrl, setPublishedUrl] = useState<string | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [versionsOpen, setVersionsOpen] = useState(false);
  const [fullscreenPreview, setFullscreenPreview] = useState(false);

  const {
    state,
    lastSaved,
    isLoading,
    isActionLoading,
    saveDraft,
    publish,
    setTemplate,
    setIntroStyle,
    updateWeddingInfo,
    setMusicSettings,
    addGalleryImage,
    removeGalleryImage,
    reorderGallery,
    addStoryItem,
    updateStoryItem,
    removeStoryItem,
    reorderStoryItems,
    updateCalendarSettings,
    updateShareSettings,
    updatePrivacySettings,
    updateRSVPSettings,
    updateSlug,
    reorderSections,
    toggleSectionVisibility,
    setBackground,
    addFreeElement,
    updateFreeElement,
    removeFreeElement,
    undo,
    redo,
    restoreVersion,
    canUndo,
    canRedo,
  } = useEditorState(invitationId);

  // Bumping the replay key alongside the style change re-mounts the preview's
  // intro motion.div, so picking an option plays it immediately — no separate
  // "play" button needed.
  const handleIntroStyleChange = (style: Parameters<typeof setIntroStyle>[0]) => {
    setIntroStyle(style);
    setIntroReplayKey((k) => k + 1);
  };

  // Cmd/Ctrl+Z undo, Cmd/Ctrl+Shift+Z redo — skipped while typing so native
  // text-field undo isn't hijacked.
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (!(e.metaKey || e.ctrlKey) || e.key.toLowerCase() !== 'z') return;
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || target?.isContentEditable) return;
      e.preventDefault();
      if (e.shiftKey) redo();
      else undo();
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [undo, redo]);

  const freeElements = (state.customLayout ?? defaultCustomLayout).freeElements;

  // Kept in sync so handleSelectElement below can read the latest freeElements
  // without depending on it directly — freeElements gets a new array reference on
  // every single edit (see updateFreeElement), which would otherwise make
  // handleSelectElement's identity change just as often, and it's passed all the
  // way down to FreeElementCanvas's onSelect prop, where that would defeat the
  // component's React.memo on every edit (not just selection changes).
  const freeElementsRef = useRef(freeElements);
  useEffect(() => { freeElementsRef.current = freeElements; }, [freeElements]);

  // Clicking any member of an existing group selects the whole group — same as
  // Figma. Shift-click toggles that element (or its whole group) in/out of the
  // current selection instead of replacing it.
  const handleSelectElement = useCallback((id: string | null, opts?: { shift?: boolean }) => {
    if (id === null) {
      setSelectedElementIds([]);
      return;
    }
    const freeElements = freeElementsRef.current;
    const el = freeElements.find((e) => e.id === id);
    const members = el?.groupId ? freeElements.filter((e) => e.groupId === el.groupId).map((e) => e.id) : [id];

    if (opts?.shift) {
      setSelectedElementIds((prev) => {
        const allSelected = members.every((m) => prev.includes(m));
        return allSelected ? prev.filter((p) => !members.includes(p)) : Array.from(new Set([...prev, ...members]));
      });
    } else {
      setSelectedElementIds(members);
    }
  }, []);

  const groupSelectedElements = () => {
    if (selectedElementIds.length < 2) return;
    const groupId = crypto.randomUUID();
    selectedElementIds.forEach((id) => updateFreeElement(id, { groupId }));
  };

  const ungroupSelectedElements = () => {
    selectedElementIds.forEach((id) => updateFreeElement(id, { groupId: null }));
  };

  // Cmd/Ctrl+G group, Cmd/Ctrl+Shift+G ungroup — same shortcut as Figma. Skipped
  // while typing, and only active with a selection so it can't fire from elsewhere
  // in the editor (e.g. other tabs) and steal the browser's own Ctrl+G for nothing.
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (!(e.metaKey || e.ctrlKey) || e.key.toLowerCase() !== 'g') return;
      if (selectedElementIds.length === 0) return;
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || target?.isContentEditable) return;
      e.preventDefault();
      if (e.shiftKey) ungroupSelectedElements();
      else groupSelectedElements();
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [selectedElementIds, freeElements]);

  // Arrow keys nudge every selected (and unlocked) element by the same delta —
  // 0.5% normally, 3% with Shift held for bigger moves. x/y are both raw %
  // values (same convention NumberField already uses), so this stays consistent
  // with every other position control even though x is %-of-width and y is
  // %-of-height under the hood.
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (!['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.key)) return;
      if (selectedElementIds.length === 0) return;
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || target?.isContentEditable) return;
      e.preventDefault();

      const step = e.shiftKey ? 3 : 0.5;
      const dx = e.key === 'ArrowLeft' ? -step : e.key === 'ArrowRight' ? step : 0;
      const dy = e.key === 'ArrowUp' ? -step : e.key === 'ArrowDown' ? step : 0;

      selectedElementIds.forEach((id) => {
        const el = freeElements.find((e2) => e2.id === id);
        if (!el || el.locked) return;
        updateFreeElement(id, {
          x: Math.min(100, Math.max(0, el.x + dx)),
          y: Math.max(0, el.y + dy),
        });
      });
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [selectedElementIds, freeElements]);

  // Delete/Backspace removes every selected element — same typing guard as the
  // shortcuts above, and the panel's trash button already allows this regardless
  // of lock, so the keyboard path matches that rather than skipping locked ones.
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (e.key !== 'Delete' && e.key !== 'Backspace') return;
      if (selectedElementIds.length === 0) return;
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || target?.isContentEditable) return;
      e.preventDefault();
      selectedElementIds.forEach((id) => removeFreeElement(id));
      setSelectedElementIds([]);
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [selectedElementIds, removeFreeElement]);

  // Cmd/Ctrl+D duplicates every selected element — same offset/z-index rule as
  // the panel's duplicate button — and selects the new copies so they can be
  // dragged right away, overriding the browser's own "bookmark page" shortcut.
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (!(e.metaKey || e.ctrlKey) || e.key.toLowerCase() !== 'd') return;
      if (selectedElementIds.length === 0) return;
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || target?.isContentEditable) return;
      e.preventDefault();

      const newIds: string[] = [];
      let zIndex = nextZIndex(freeElements);
      selectedElementIds.forEach((id) => {
        const el = freeElements.find((e2) => e2.id === id);
        if (!el) return;
        const newId = crypto.randomUUID();
        addFreeElement({
          ...el,
          id: newId,
          x: Math.min(el.x + 4, 100 - el.width),
          y: el.y + 4,
          zIndex: zIndex++,
        });
        newIds.push(newId);
      });
      setSelectedElementIds(newIds);
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [selectedElementIds, freeElements, addFreeElement]);

  const sections = [
    { id: 'template', label: '템플릿', icon: Palette },
    { id: 'info', label: '정보', icon: FileText },
    { id: 'order', label: '순서', icon: ListOrdered },
    { id: 'elements', label: '요소', icon: Sticker },
    { id: 'gallery', label: '갤러리', icon: Image },
    { id: 'story', label: '스토리', icon: BookHeart },
    { id: 'music', label: '음악', icon: Music },
    { id: 'rsvp', label: '참석여부', icon: ClipboardCheck },
    { id: 'share', label: '공유', icon: Share2 },
    { id: 'privacy', label: '보안', icon: Lock },
  ];

  const handlePublish = async () => {
    const id = await publish();
    if (id) {
      const identifier = state.slug || id;
      const url = `${window.location.origin}/invitation/${identifier}`;
      setPublishedUrl(url);
    }
  };

  const handleCopyLink = async () => {
    if (!publishedUrl) return;
    try {
      await navigator.clipboard.writeText(publishedUrl);
      toast.success('링크가 복사되었습니다');
    } catch {
      toast.error('복사에 실패했습니다');
    }
  };

  if (isCreating || isLoading) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <div className="flex items-center gap-3 text-muted-foreground">
          <Loader2 className="h-5 w-5 animate-spin" />
          <span>{isCreating ? '새 청첩장을 만드는 중...' : '불러오는 중...'}</span>
        </div>
      </div>
    );
  }

  // Mobile layout
  if (isMobile) {
    return (
      <div className="h-screen flex flex-col bg-background overflow-hidden">
        <header className="sticky top-0 z-50 glass border-b border-border">
          <div className="flex items-center justify-between px-4 h-14 gap-2">
            <Link href="/dashboard" className="flex items-center gap-2 shrink-0">
              <ArrowLeft className="h-5 w-5" />
            </Link>
            <div className="flex items-center gap-1 shrink-0">
              <Button variant="ghost" size="icon" className="h-8 w-8" onClick={undo} disabled={!canUndo} aria-label="실행 취소">
                <Undo2 className="h-4 w-4" />
              </Button>
              <Button variant="ghost" size="icon" className="h-8 w-8" onClick={redo} disabled={!canRedo} aria-label="다시 실행">
                <Redo2 className="h-4 w-4" />
              </Button>
            </div>
            <div className="flex-1 min-w-0 flex justify-center">
              <SaveStatus lastSaved={lastSaved} />
            </div>
            <Button size="sm" onClick={handlePublish} disabled={isActionLoading}>
              {isActionLoading ? <Loader2 className="h-4 w-4 animate-spin" /> : '발행'}
            </Button>
          </div>
        </header>

        <div className="border-b border-border">
          <div className="flex">
            {(['edit', 'preview', 'templates'] as const).map((tab) => (
              <button
                key={tab}
                onClick={() => setMobileTab(tab)}
                className={cn('flex-1 py-3 text-sm font-medium transition-colors relative', mobileTab === tab ? 'text-foreground' : 'text-muted-foreground')}
              >
                {{ edit: '편집', preview: '미리보기', templates: '템플릿' }[tab]}
                {mobileTab === tab && <motion.div layoutId="mobile-tab" className="absolute bottom-0 left-0 right-0 h-0.5 bg-foreground" />}
              </button>
            ))}
          </div>
        </div>

        <div className="flex-1 overflow-auto">
          <AnimatePresence mode="wait">
            {mobileTab === 'edit' && (
              <motion.div key="edit" initial={{ opacity: 0, x: -20 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: 20 }} className="p-4 space-y-6">
                <WeddingInfoForm info={state.weddingInfo} onChange={updateWeddingInfo} calendarSettings={state.calendarSettings} onCalendarChange={updateCalendarSettings} />
                <SectionReorderList sections={(state.customLayout ?? defaultCustomLayout).sections} onReorder={reorderSections} onToggleVisibility={toggleSectionVisibility} />
                <div className="space-y-2">
                  <p className="text-sm font-medium">요소 캔버스</p>
                  <p className="text-xs text-muted-foreground">캔버스 안에서 스티커·텍스트를 직접 드래그해 위치를 옮기고, 모서리를 잡아 크기·회전을 조절할 수 있어요.</p>
                  <div className="rounded-lg border border-border overflow-hidden" style={{ height: 720 }}>
                    <InvitationPreview
                      state={state}
                      invitationId={invitationId}
                      elementsEditable
                      selectedElementIds={selectedElementIds}
                      onSelectElement={handleSelectElement}
                      onChangeElement={updateFreeElement}
                      onCanvasSize={setCanvasSize}
                    />
                  </div>
                </div>
                <ElementPanel
                  uid={auth.currentUser?.uid ?? ''}
                  elements={freeElements}
                  selectedIds={selectedElementIds}
                  onSelect={handleSelectElement}
                  onAdd={addFreeElement}
                  onUpdate={updateFreeElement}
                  onRemove={removeFreeElement}
                  onGroup={groupSelectedElements}
                  onUngroup={ungroupSelectedElements}
                  canvasSize={canvasSize}
                />
                <MusicControls settings={state.musicSettings} onChange={setMusicSettings} />
                <GalleryUploader images={state.gallery} onAdd={addGalleryImage} onRemove={removeGalleryImage} onReorder={reorderGallery} />
                <StoryEditor items={state.storyItems} onAdd={addStoryItem} onUpdate={updateStoryItem} onRemove={removeStoryItem} onReorder={reorderStoryItems} />
                <RSVPSettingsForm rsvpSettings={state.rsvpSettings} onChange={updateRSVPSettings} />
                <ShareSettingsForm
                  shareSettings={state.shareSettings}
                  calendarSettings={state.calendarSettings}
                  weddingInfo={state.weddingInfo}
                  onShareChange={updateShareSettings}
                  onCalendarChange={updateCalendarSettings}
                  slug={state.slug}
                  invitationId={invitationId}
                  onSlugChange={updateSlug}
                />
                <PrivacySettingsForm privacySettings={state.privacySettings} onChange={updatePrivacySettings} weddingDate={state.weddingInfo.weddingDate} />
              </motion.div>
            )}
            {mobileTab === 'preview' && (
              <motion.div key="preview" initial={{ opacity: 0, x: -20 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: 20 }} className="h-full">
                <InvitationPreview state={state} invitationId={invitationId} />
              </motion.div>
            )}
            {mobileTab === 'templates' && (
              <motion.div key="templates" initial={{ opacity: 0, x: -20 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: 20 }} className="p-4 space-y-6">
                <TemplateSelector selected={state.template} onSelect={setTemplate} />
                <BackgroundPicker background={(state.customLayout ?? defaultCustomLayout).background} templateBg={templateConfig[state.template].bg} onChange={setBackground} />
                <IntroStylePicker value={state.introStyle ?? 'fade'} onChange={handleIntroStyleChange} />
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      </div>
    );
  }

  // Desktop layout
  return (
    <div className="h-screen flex flex-col bg-background overflow-hidden">
      <header className="sticky top-0 z-50 glass border-b border-border">
        <div className="flex items-center justify-between px-4 h-14">
          <div className="flex items-center gap-4">
            <Link href="/dashboard" className="flex items-center gap-2 text-muted-foreground hover:text-foreground transition-colors">
              <ArrowLeft className="h-5 w-5" />
              <span className="text-sm">돌아가기</span>
            </Link>
            <div className="h-4 w-px bg-border" />
            <Link href="/dashboard" className="flex items-center gap-2">
              <Logo width={120} height={20} />
            </Link>
          </div>

          <div className="flex items-center gap-3">
            <div className="flex items-center gap-1">
              <Button variant="ghost" size="icon" className="h-8 w-8" onClick={undo} disabled={!canUndo} aria-label="실행 취소" title="실행 취소 (⌘Z)">
                <Undo2 className="h-4 w-4" />
              </Button>
              <Button variant="ghost" size="icon" className="h-8 w-8" onClick={redo} disabled={!canRedo} aria-label="다시 실행" title="다시 실행 (⌘⇧Z)">
                <Redo2 className="h-4 w-4" />
              </Button>
            </div>

            <div className="h-4 w-px bg-border" />

            <SaveStatus lastSaved={lastSaved} />

            <div className="h-4 w-px bg-border" />

            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="outline" size="sm">
                  <MoreVertical className="h-4 w-4" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuItem onClick={() => setSettingsOpen(true)}>
                  <Settings className="mr-2 h-4 w-4" />
                  설정
                </DropdownMenuItem>
                <DropdownMenuItem onClick={() => setFullscreenPreview(true)}>
                  <Eye className="mr-2 h-4 w-4" />
                  전체 화면 미리보기
                </DropdownMenuItem>
                <DropdownMenuItem onClick={() => setVersionsOpen(true)}>
                  <History className="mr-2 h-4 w-4" />
                  버전 기록
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>

            <Button variant="outline" size="sm" onClick={saveDraft} disabled={isActionLoading}>
              {isActionLoading ? <Loader2 className="h-4 w-4 animate-spin mr-1" /> : <Save className="h-4 w-4 mr-1" />}
              임시저장
            </Button>

            <Button size="sm" onClick={handlePublish} disabled={isActionLoading}>
              {isActionLoading ? <Loader2 className="h-4 w-4 animate-spin mr-1" /> : null}
              발행
            </Button>
          </div>
        </div>
      </header>

      <div className="flex-1 flex min-h-0">
        <div className="w-[420px] border-r border-border flex flex-col min-h-0">
          <div className="border-b border-border">
            <Tabs value={activeSection} onValueChange={setActiveSection}>
              <TabsList className="w-full h-auto p-1 bg-transparent grid grid-cols-4 gap-1">
                {sections.map((section) => (
                  <TabsTrigger
                    key={section.id}
                    value={section.id}
                    className="gap-1.5 rounded-md data-[state=active]:bg-muted"
                  >
                    <section.icon className="h-4 w-4" />
                    <span>{section.label}</span>
                  </TabsTrigger>
                ))}
              </TabsList>
            </Tabs>
          </div>

          <div className="flex-1 overflow-y-auto">
            <div className="p-4">
              <Tabs value={activeSection} onValueChange={setActiveSection}>
                <TabsContent value="template" className="mt-0 space-y-6">
                  <TemplateSelector selected={state.template} onSelect={setTemplate} />
                  <BackgroundPicker background={(state.customLayout ?? defaultCustomLayout).background} templateBg={templateConfig[state.template].bg} onChange={setBackground} />
                  <IntroStylePicker value={state.introStyle ?? 'fade'} onChange={handleIntroStyleChange} />
                </TabsContent>
                <TabsContent value="info" className="mt-0">
                  <WeddingInfoForm info={state.weddingInfo} onChange={updateWeddingInfo} calendarSettings={state.calendarSettings} onCalendarChange={updateCalendarSettings} />
                </TabsContent>
                <TabsContent value="order" className="mt-0">
                  <SectionReorderList sections={(state.customLayout ?? defaultCustomLayout).sections} onReorder={reorderSections} onToggleVisibility={toggleSectionVisibility} />
                </TabsContent>
                <TabsContent value="elements" className="mt-0">
                  <ElementPanel
                    uid={auth.currentUser?.uid ?? ''}
                    elements={freeElements}
                    selectedIds={selectedElementIds}
                    onSelect={handleSelectElement}
                    onAdd={addFreeElement}
                    onUpdate={updateFreeElement}
                    onRemove={removeFreeElement}
                    onGroup={groupSelectedElements}
                    onUngroup={ungroupSelectedElements}
                    canvasSize={canvasSize}
                  />
                </TabsContent>
                <TabsContent value="gallery" className="mt-0">
                  <GalleryUploader images={state.gallery} onAdd={addGalleryImage} onRemove={removeGalleryImage} onReorder={reorderGallery} />
                </TabsContent>
                <TabsContent value="story" className="mt-0">
                  <StoryEditor items={state.storyItems} onAdd={addStoryItem} onUpdate={updateStoryItem} onRemove={removeStoryItem} onReorder={reorderStoryItems} />
                </TabsContent>
                <TabsContent value="music" className="mt-0">
                  <MusicControls settings={state.musicSettings} onChange={setMusicSettings} />
                </TabsContent>
                <TabsContent value="rsvp" className="mt-0">
                  <RSVPSettingsForm rsvpSettings={state.rsvpSettings} onChange={updateRSVPSettings} />
                </TabsContent>
                <TabsContent value="share" className="mt-0">
                  <ShareSettingsForm
                    shareSettings={state.shareSettings}
                    calendarSettings={state.calendarSettings}
                    weddingInfo={state.weddingInfo}
                    onShareChange={updateShareSettings}
                    onCalendarChange={updateCalendarSettings}
                    slug={state.slug}
                    invitationId={invitationId}
                    onSlugChange={updateSlug}
                  />
                </TabsContent>
                <TabsContent value="privacy" className="mt-0">
                  <PrivacySettingsForm privacySettings={state.privacySettings} onChange={updatePrivacySettings} weddingDate={state.weddingInfo.weddingDate} />
                </TabsContent>
              </Tabs>
            </div>
          </div>
        </div>

        <div className="flex-1 bg-muted/30">
          <InvitationPreview
            state={state}
            invitationId={invitationId}
            elementsEditable={activeSection === 'elements'}
            selectedElementIds={selectedElementIds}
            onSelectElement={handleSelectElement}
            onChangeElement={updateFreeElement}
            onCanvasSize={setCanvasSize}
            introReplayKey={introReplayKey}
          />
        </div>
      </div>

      {/* Publish success dialog */}
      <Dialog open={!!publishedUrl} onOpenChange={(open) => !open && setPublishedUrl(null)}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle className="font-serif">발행 완료 🎉</DialogTitle>
          </DialogHeader>
          <div className="space-y-4">
            <p className="text-sm text-muted-foreground">아래 링크를 복사해서 하객분들께 공유하세요.</p>
            <div className="flex items-center gap-2 p-3 rounded-lg bg-muted text-sm break-all">
              <LinkIcon className="h-4 w-4 shrink-0 text-muted-foreground" />
              <span className="flex-1 text-xs">{publishedUrl}</span>
            </div>
            <div className="flex gap-2">
              <Button className="flex-1" onClick={handleCopyLink}>
                <Copy className="h-4 w-4 mr-2" />
                링크 복사
              </Button>
              <Button variant="outline" asChild>
                <a href={publishedUrl ?? ''} target="_blank" rel="noopener noreferrer">
                  미리보기
                </a>
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      <EditorSettingsDialog
        open={settingsOpen}
        onOpenChange={setSettingsOpen}
        uid={auth.currentUser?.uid ?? ''}
        invitationId={invitationId}
        slug={state.slug}
        onSlugChange={updateSlug}
        onDeleted={() => router.push('/dashboard')}
        onDuplicated={(newId) => router.push(`/editor/${newId}`)}
      />

      <VersionHistoryDialog
        open={versionsOpen}
        onOpenChange={setVersionsOpen}
        invitationId={invitationId}
        onRestore={restoreVersion}
      />

      {/* Fullscreen preview */}
      <AnimatePresence>
        {fullscreenPreview && (
          <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="fixed inset-0 z-[100] bg-muted/30">
            <Button variant="outline" size="icon" className="absolute top-4 right-4 z-10 bg-background" onClick={() => setFullscreenPreview(false)}>
              <X className="h-4 w-4" />
            </Button>
            <div className="h-full overflow-auto">
              <InvitationPreview state={state} invitationId={invitationId} />
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
