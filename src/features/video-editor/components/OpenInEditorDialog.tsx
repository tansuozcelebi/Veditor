import { useCallback, useEffect, useRef, useState } from 'react';
import { FilePlus2, ListEnd, LoaderCircle } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { useI18n, type EditorSession } from '../hooks/useEditor';
import { openInEditor, projectInEditor, type OpenProject } from '../engine/handoff';

/**
 * Takes a file made elsewhere in the app into the editor. With an empty editor it goes straight in;
 * with a project there – open, or saved from the last visit – the user says whether the file joins it
 * or starts a new one, and the project is kept in both cases. `onClose(true)` = it is in the editor.
 */
export function OpenInEditorDialog({ session, file, onClose }: { session: EditorSession; file: File; onClose: (opened: boolean) => void }) {
  const { t } = useI18n();
  const [project, setProject] = useState<OpenProject | null>(null);
  const [stage, setStage] = useState<'looking' | 'asking' | 'busy'>('looking');
  const [error, setError] = useState<string | null>(null);
  const started = useRef(false);

  const run = useCallback(async (how: 'add' | 'new', open: OpenProject | null) => {
    setStage('busy'); setError(null);
    try {
      const missing = await openInEditor(session, file, how, open);
      if (missing) toast.warning(t('handoff.missing', { n: missing }), { duration: 10000 });
      onClose(true);
    } catch (e) {
      setError(String((e as Error)?.message ?? e));
      // whatever got done before the failure is in the editor now, so look again before asking again
      const now = await projectInEditor(session);
      setProject(now ?? { name: session.store.project.name, clips: 0, stored: null });
      setStage('asking');
    }
  }, [session, file, onClose, t]);

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    void projectInEditor(session).then((p) => { if (p) { setProject(p); setStage('asking'); } else void run('add', null); });
  }, [session, run]);

  return (
    <Dialog open onOpenChange={(o) => { if (!o && stage !== 'busy') onClose(false); }}>
      <DialogContent id="openInEditor" className="dark bg-background text-foreground flex flex-col gap-4">
        <div className="pr-8">
          <DialogTitle>{t(stage === 'asking' ? 'handoff.title' : 'handoff.looking')}</DialogTitle>
          <DialogDescription>{stage === 'asking' && project ? t('handoff.desc', { name: project.name || '—', n: project.clips, file: file.name }) : t('handoff.busy')}</DialogDescription>
        </div>
        {error && <p role="alert" className="text-sm text-red-400">{t('handoff.failed', { e: error })}</p>}
        {stage === 'asking' ? (
          <div className="flex flex-col gap-2">
            <Button id="btnHandoffAdd" onClick={() => void run('add', project)}><ListEnd /> {t('handoff.add')}</Button>
            <Button id="btnHandoffNew" variant="secondary" onClick={() => void run('new', project)}><FilePlus2 /> {t('handoff.new')}</Button>
            <Button id="btnHandoffCancel" variant="ghost" onClick={() => onClose(false)}>{t('handoff.cancel')}</Button>
          </div>
        ) : <LoaderCircle className="mx-auto size-6 animate-spin" />}
      </DialogContent>
    </Dialog>
  );
}
