import { useSearchParams } from 'react-router-dom'
import { firstUrl } from '../lib/parse'
import { PostScreen } from './Post'

/**
 * Web Share Target: on Android, "Share" on a Facebook post and choose this app.
 * The OS opens /share?title=…&text=…&url=…; we prefill the add-a-link form.
 */
export function SharePage() {
  const [p] = useSearchParams()
  const text = [p.get('title'), p.get('text')].filter(Boolean).join('\n')
  const url = firstUrl(p.get('url'), p.get('text'), p.get('title'))
  return <PostScreen mode="link" prefill={{ url, text }} />
}
