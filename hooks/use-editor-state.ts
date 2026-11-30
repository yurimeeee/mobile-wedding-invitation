'use client'

import { useState, useEffect, useCallback, useRef } from 'react'
import { toast } from 'sonner'
import { auth } from '@/lib/firebase'
import { saveInvitation, loadInvitation } from '@/lib/invitation-service'
import {
  type EditorState,
  type TemplateType,
  type WeddingInfo,
  type MusicSettings,
  type GalleryImage,
  type StoryItem,
  type CalendarSettings,
  type ShareSettings,
  type PrivacySettings,
  type RSVPSettings,
  type SectionInstance,
  type FreeElement,
  type CanvasBackground,
  type CustomLayout,
  type IntroStyle,
  defaultWeddingInfo,
  defaultMusicSettings,
  defaultCalendarSettings,
  defaultShareSettings,
  defaultPrivacySettings,
  defaultRSVPSettings,
  defaultCustomLayout,
  defaultStoryItems,
  templates,
} from '@/lib/types'

// Consecutive customLayout edits fired within this window (e.g. every tick of a
// slider drag, or a Konva drag/transform gesture) collapse into a single undo
// step instead of one step per tick.
const HISTORY_COMMIT_DELAY_MS = 400
const MAX_HISTORY = 50

export type { EditorState }

const initialState: EditorState = {
  template: 'classic-elegant',
  weddingInfo: defaultWeddingInfo,
  musicSettings: defaultMusicSettings,
  gallery: [],
  storyItems: defaultStoryItems,
  calendarSettings: defaultCalendarSettings,
  shareSettings: defaultShareSettings,
  privacySettings: defaultPrivacySettings,
  rsvpSettings: defaultRSVPSettings,
  slug: '',
  mode: 'template',
  customLayout: defaultCustomLayout,
  introStyle: 'fade',
}

export function useEditorState(invitationId: string) {
  const [state, setState] = useState<EditorState>(initialState)
  const [lastSaved, setLastSaved] = useState<Date | null>(null)
  const [isActionLoading, setIsActionLoading] = useState(false)
  const [isLoading, setIsLoading] = useState(!!invitationId)

  // Ref to track latest state without triggering effects
  const stateRef = useRef(state)
  useEffect(() => { stateRef.current = state }, [state])

  // --- Undo/redo history for the custom layout editor (sections, background, free elements) ---
  const [history, setHistory] = useState<{ past: CustomLayout[]; future: CustomLayout[] }>({ past: [], future: [] })
  const pendingSnapshotRef = useRef<CustomLayout | null>(null)
  const historyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  useEffect(() => () => {
    if (historyTimerRef.current) clearTimeout(historyTimerRef.current)
  }, [])

  // Stable (empty deps) — only ever touches refs and the setHistory updater, so it's
  // safe to memoize forever. updateFreeElement below needs this specifically: it's
  // passed all the way down to FreeElementCanvas's onChange prop, where an unstable
  // identity would defeat that component's React.memo on every single edit.
  const scheduleHistoryCommit = useCallback((prevLayout: CustomLayout) => {
    if (!pendingSnapshotRef.current) pendingSnapshotRef.current = prevLayout
    if (historyTimerRef.current) clearTimeout(historyTimerRef.current)
    historyTimerRef.current = setTimeout(() => {
      historyTimerRef.current = null
      const snapshot = pendingSnapshotRef.current
      pendingSnapshotRef.current = null
      if (!snapshot) return
      setHistory((h) => ({ past: [...h.past, snapshot].slice(-MAX_HISTORY), future: [] }))
    }, HISTORY_COMMIT_DELAY_MS)
  }, [])

  // Folds an in-flight (not yet debounced) edit into `past` immediately, so
  // undo/redo triggered mid-gesture doesn't lose or misplace that edit.
  const flushPendingHistory = () => {
    if (historyTimerRef.current) {
      clearTimeout(historyTimerRef.current)
      historyTimerRef.current = null
    }
    const snapshot = pendingSnapshotRef.current
    pendingSnapshotRef.current = null
    if (snapshot) {
      setHistory((h) => ({ past: [...h.past, snapshot].slice(-MAX_HISTORY), future: [] }))
    }
  }

  const undo = () => {
    const pending = pendingSnapshotRef.current
    const hasPending = pending !== null
    if (!hasPending && history.past.length === 0) return

    // 보류 중인 스냅샷이 있으면 flush로 past에 들어갈 값이 바로 그 값이므로,
    // setHistory 업데이터 안에서 다시 꺼내 볼 필요 없이 미리 알 수 있다.
    const prevLayout = hasPending ? pending : history.past[history.past.length - 1]
    const currentLayout = stateRef.current.customLayout ?? defaultCustomLayout

    flushPendingHistory()
    setHistory((h) => ({ past: h.past.slice(0, -1), future: [currentLayout, ...h.future] }))
    setState((s) => ({ ...s, customLayout: prevLayout }))
  }

  const redo = () => {
    if (history.future.length === 0) return
    const nextLayout = history.future[0]
    const currentLayout = stateRef.current.customLayout ?? defaultCustomLayout

    setHistory((h) => ({ past: [...h.past, currentLayout], future: h.future.slice(1) }))
    setState((s) => ({ ...s, customLayout: nextLayout }))
  }

  // Load existing invitation from Firestore
  useEffect(() => {
    if (!invitationId) return
    loadInvitation(invitationId)
      .then((data) => {
        if (data) {
          setState(data)
          setHistory({ past: [], future: [] })
        }
      })
      .catch(() => toast.error('청첩장을 불러오는 데 실패했습니다'))
      .finally(() => setIsLoading(false))
  }, [invitationId])

  // --- State updaters ---
  const setTemplate = (template: TemplateType) => {
    setState((prev) => ({ ...prev, template }))
  }

  const setIntroStyle = (introStyle: IntroStyle) => {
    setState((prev) => ({ ...prev, introStyle }))
  }

  const updateWeddingInfo = (updates: Partial<WeddingInfo>) => {
    setState((prev) => ({ ...prev, weddingInfo: { ...prev.weddingInfo, ...updates } }))
  }

  const setMusicSettings = (settings: MusicSettings) => {
    setState((prev) => ({ ...prev, musicSettings: settings }))
  }

  const addGalleryImage = (image: GalleryImage) => {
    setState((prev) => ({ ...prev, gallery: [...prev.gallery, image] }))
  }

  const removeGalleryImage = (id: string) => {
    setState((prev) => ({ ...prev, gallery: prev.gallery.filter((img) => img.id !== id) }))
  }

  const reorderGallery = (images: GalleryImage[]) => {
    setState((prev) => ({ ...prev, gallery: images }))
  }

  const addStoryItem = (item: StoryItem) => {
    setState((prev) => ({ ...prev, storyItems: [...prev.storyItems, item] }))
  }

  const updateStoryItem = (id: string, updates: Partial<StoryItem>) => {
    setState((prev) => ({
      ...prev,
      storyItems: prev.storyItems.map((item) => (item.id === id ? { ...item, ...updates } : item)),
    }))
  }

  const removeStoryItem = (id: string) => {
    setState((prev) => ({ ...prev, storyItems: prev.storyItems.filter((item) => item.id !== id) }))
  }

  const reorderStoryItems = (items: StoryItem[]) => {
    setState((prev) => ({ ...prev, storyItems: items }))
  }

  const updateCalendarSettings = (updates: Partial<CalendarSettings>) => {
    setState((prev) => ({ ...prev, calendarSettings: { ...prev.calendarSettings, ...updates } }))
  }

  const updateShareSettings = (updates: Partial<ShareSettings>) => {
    setState((prev) => ({ ...prev, shareSettings: { ...prev.shareSettings, ...updates } }))
  }

  const updatePrivacySettings = (updates: Partial<PrivacySettings>) => {
    setState((prev) => ({ ...prev, privacySettings: { ...prev.privacySettings, ...updates } }))
  }

  const updateRSVPSettings = (updates: Partial<RSVPSettings>) => {
    setState((prev) => ({ ...prev, rsvpSettings: { ...prev.rsvpSettings, ...updates } }))
  }

  const updateSlug = (slug: string) => {
    setState((prev) => ({ ...prev, slug }))
  }

  const reorderSections = (sections: SectionInstance[]) => {
    scheduleHistoryCommit(stateRef.current.customLayout ?? defaultCustomLayout)
    setState((prev) => ({
      ...prev,
      customLayout: { ...(prev.customLayout ?? defaultCustomLayout), sections },
    }))
  }

  const toggleSectionVisibility = (id: string) => {
    scheduleHistoryCommit(stateRef.current.customLayout ?? defaultCustomLayout)
    setState((prev) => {
      const layout = prev.customLayout ?? defaultCustomLayout
      return {
        ...prev,
        customLayout: {
          ...layout,
          sections: layout.sections.map((s) => (s.id === id ? { ...s, visible: !s.visible } : s)),
        },
      }
    })
  }

  const setBackground = (background: CanvasBackground) => {
    scheduleHistoryCommit(stateRef.current.customLayout ?? defaultCustomLayout)
    setState((prev) => ({
      ...prev,
      customLayout: { ...(prev.customLayout ?? defaultCustomLayout), background },
    }))
  }

  const addFreeElement = (element: FreeElement) => {
    scheduleHistoryCommit(stateRef.current.customLayout ?? defaultCustomLayout)
    setState((prev) => {
      const layout = prev.customLayout ?? defaultCustomLayout
      return { ...prev, customLayout: { ...layout, freeElements: [...layout.freeElements, element] } }
    })
  }

  // Stable (deps only on the already-stable scheduleHistoryCommit) for the same
  // reason as scheduleHistoryCommit above — this is FreeElementCanvas's onChange.
  const updateFreeElement = useCallback((id: string, updates: Partial<FreeElement>) => {
    scheduleHistoryCommit(stateRef.current.customLayout ?? defaultCustomLayout)
    setState((prev) => {
      const layout = prev.customLayout ?? defaultCustomLayout
      return {
        ...prev,
        customLayout: {
          ...layout,
          freeElements: layout.freeElements.map((el) => (el.id === id ? { ...el, ...updates } : el)),
        },
      }
    })
  }, [scheduleHistoryCommit])

  const removeFreeElement = (id: string) => {
    scheduleHistoryCommit(stateRef.current.customLayout ?? defaultCustomLayout)
    setState((prev) => {
      const layout = prev.customLayout ?? defaultCustomLayout
      return { ...prev, customLayout: { ...layout, freeElements: layout.freeElements.filter((el) => el.id !== id) } }
    })
  }

  // Restoring a version snapshot replaces the whole state and resets undo history —
  // the restored layout isn't meaningfully continuous with whatever was being edited before.
  const restoreVersion = (restored: EditorState) => {
    setState(restored)
    setHistory({ past: [], future: [] })
  }

  // --- Manual save / publish ---
  const saveDraft = async () => {
    const user = auth.currentUser
    if (!user || !invitationId) return
    setIsActionLoading(true)
    try {
      const { gallery, storyItems, musicSettings, shareSettings } = await saveInvitation(user.uid, invitationId, stateRef.current, 'draft')
      setState((prev) => ({ ...prev, gallery, storyItems, musicSettings, shareSettings }))
      setLastSaved(new Date())
      toast.success('임시저장되었습니다')
    } catch {
      toast.error('저장에 실패했습니다')
    } finally {
      setIsActionLoading(false)
    }
  }

  const publish = async (): Promise<string | null> => {
    const user = auth.currentUser
    if (!user || !invitationId) return null
    setIsActionLoading(true)
    try {
      const { gallery, storyItems, musicSettings, shareSettings } = await saveInvitation(user.uid, invitationId, stateRef.current, 'published')
      setState((prev) => ({ ...prev, gallery, storyItems, musicSettings, shareSettings }))
      setLastSaved(new Date())
      return invitationId
    } catch {
      toast.error('발행에 실패했습니다')
      return null
    } finally {
      setIsActionLoading(false)
    }
  }

  return {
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
    canUndo: history.past.length > 0,
    canRedo: history.future.length > 0,
    templates,
  }
}
