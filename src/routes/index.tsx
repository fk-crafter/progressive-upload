import { createFileRoute } from '@tanstack/react-router'
import { ProgressiveImageUploader } from '../components/ProgressiveImageUploader'

export const Route = createFileRoute('/')({ component: Home })

function Home() {
  return (
    <main className="relative flex min-h-screen flex-col items-center justify-center bg-[radial-gradient(circle_at_50%_35%,#faf9f6_0%,#f1efec_60%,#e7e5e0_100%)] px-6 py-10 text-stone-900">
      <ProgressiveImageUploader uploadDuration={6.0} />
    </main>
  )
}
