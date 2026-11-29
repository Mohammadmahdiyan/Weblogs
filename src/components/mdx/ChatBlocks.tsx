import type { CSSProperties, ReactNode } from 'react'
import { clsx } from 'clsx'
import { ProfileAvatar } from '../ProfileAvatar'

/**
 * A run of chat bubbles, drawn like a Telegram chat. See src/lib/chat.ts for the Markdown syntax: the question/answer
 * chat inside an accordion item (`chatKind="qa"`) and the `::chat` element (`chatKind="chat"`).
 */
export function ChatThread({ children, chatKind = 'qa' }: { children?: ReactNode; chatKind?: string }) {
  return (
    <div role="group" aria-label={chatKind === 'qa' ? 'پرسش و پاسخ' : 'گفت‌وگو'} className="md-chat" data-kind={chatKind}>
      {children}
    </div>
  )
}

export function ChatMessage({
  chatRole = 'answer',
  chatLabel = '',
  chatIndex = '0',
  chatGroup = 'single',
  chatAvatar = 'none',
  chatInitial = '',
  children,
}: {
  chatRole?: string
  chatLabel?: string
  chatIndex?: string
  /** Where this bubble stands in a run from the same side: single, first, middle or last. */
  chatGroup?: string
  /** `letter`: a circle with `chatInitial`; `profile`: the site owner's picture; `none`: no avatar. */
  chatAvatar?: string
  chatInitial?: string
  children?: ReactNode
}) {
  const question = chatRole === 'question'
  // Like Telegram, the avatar sits beside the LAST bubble of a run; the bubbles above it keep the room free.
  const showAvatar = chatGroup === 'last' || chatGroup === 'single'
  return (
    <div
      className={clsx('md-chat-row', question ? 'md-chat-question' : 'md-chat-answer')}
      data-group={chatGroup}
      style={{ '--i': Number(chatIndex) || 0 } as CSSProperties}
    >
      {chatAvatar !== 'none' && (
        <span aria-hidden="true" className="md-chat-avatar" data-hidden={showAvatar ? undefined : 'true'}>
          {showAvatar && (chatAvatar === 'profile' ? <ProfileAvatar fallback="ج" /> : chatInitial)}
        </span>
      )}
      <div className="md-chat-bubble">
        {chatLabel && <span className="md-chat-label">{chatLabel}</span>}
        <div className="md-chat-text">{children}</div>
      </div>
    </div>
  )
}
