// Public entry point of the video editor feature module.
// Usage in a host app:  import { VideoEditor } from '@/features/video-editor';
export { VideoEditor, type VideoEditorProps } from './components/VideoEditor';
export { createEditorSession, getDefaultEditorSession, resetDefaultEditorSession, type EditorSession, type EditorContextValue } from './hooks/useEditor';
export { Store, formatTime, formatDurationShort, formatBytes } from './engine/state';
export { Player } from './engine/player';
export { Exporter, supportedFormats } from './engine/exporter';
export { setLang, getLang, t, onLangChange, type Lang } from './engine/i18n';
// For a host that produces media of its own (a recording, a download) and wants it in the editor.
export { importFiles, ACCEPT_ATTRIBUTE } from './engine/media';
export { fixWebmDuration } from './engine/webm-fix';
export { convertToMp4, type TranscodeProgress } from './engine/transcode';
export type * from './engine/types';
// Bringing a file made elsewhere in the app into the editor without losing the project that is in it.
export { OpenInEditorDialog } from './components/OpenInEditorDialog';
// Help and About, for the host's own pages, and the template list.
export { AboutArticle, HelpArticle } from './components/HelpContent';
export { TEMPLATES, TEMPLATE_CATEGORIES } from './engine/templates';
export { useI18n } from './hooks/useEditor';
