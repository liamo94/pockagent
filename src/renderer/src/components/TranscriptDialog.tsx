import { AudioLinesIcon } from 'lucide-react'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { useStore } from '@/lib/store'

/** An audio file's transcript, which is what the model reads in its place (core/ai/transcription.ts). */
export function TranscriptDialog() {
  const transcript = useStore((s) => s.transcript)
  const showTranscript = useStore((s) => s.showTranscript)
  return (
    <Dialog open={!!transcript} onOpenChange={(open) => !open && showTranscript(null)}>
      {/* The theme's background lets the window's blur through, so the dialog uses the popover's. */}
      <DialogContent className="gap-3 bg-popover p-4 sm:max-w-lg">
        <DialogHeader className="text-left">
          <DialogTitle className="flex items-center gap-1.5 text-base">
            <AudioLinesIcon className="size-4 text-teal" /> {transcript?.name}
          </DialogTitle>
          <DialogDescription>The model reads this transcript in place of the audio.</DialogDescription>
        </DialogHeader>
        <div className="max-h-[50vh] overflow-y-auto text-sm whitespace-pre-wrap select-text">
          {transcript?.text || 'No speech was found in it.'}
        </div>
      </DialogContent>
    </Dialog>
  )
}
