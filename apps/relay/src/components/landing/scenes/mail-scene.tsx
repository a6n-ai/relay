import { useCallback } from 'react'
import Mail from "lucide-react/icons/mail";
import { Stage } from './kit/stage'
import { Window } from './kit/window'
import { Collapse } from './kit/motion/Collapse'
import type { Act } from './kit/act'
import type { SceneProps } from '../scene-tile'
import { Side } from './side'
import './look.css'
import './mail-scene.css'

// A customer writes to the shared support mailbox, someone on the team
// answers, and the customer's thanks lands in the same conversation. Plays
// once and rests on the finished conversation.

type S = { focus: boolean; draft: string; sent: boolean; thanks: boolean }

const REPLY = 'Hi Mia, no problem. It now goes to 12 Quay Street.'
const THANKS = 'That was quick, thank you!'
const START: S = { focus: false, draft: '', sent: false, thanks: false }
const DONE: S = { focus: false, draft: '', sent: true, thanks: true }

const OTHERS = [
  ['Theo Okafor', 'Could you add our VAT number to the invoice?', '10:25'],
  ['Ines Duarte', 'You: A large is on its way.', '09:47'],
  ['Kai Brandt', 'You: Yes, we ship to Norway.', '09:24'],
  ['Rosa Lind', 'You: Of course. We added a card as well.', 'Tue'],
  ['Omar Haddad', 'You: Thank you for the photo, Omar.', 'Tue'],
] as const

async function script(a: Act<S>) {
  await a.wait(1000)
  a.mark('write')
  await a.click({ at: 'draft', x: 0.3, y: 0.5 })
  a.put({ focus: true })
  await a.wait(200)
  await a.type('draft', REPLY, { interval: 38 })
  await a.wait(250)
  a.mark('send')
  await a.click('send')
  a.put({ sent: true, draft: '', focus: false })
  await a.wait(300)
  await a.move({ at: 'send', x: 0.5, y: -2.6 }, { duration: 700 })
  await a.wait(500)
  a.mark('thanks')
  a.put({ thanks: true })
  await a.wait(2200)
}

export function MailScene({ still, onEnd }: SceneProps) {
  // The stage starts over when it is handed another script, so this one stays the same between renders.
  const run = useCallback(
    async (a: Act<S>) => {
      await script(a)
      onEnd()
    },
    [onEnd],
  )
  return (
    <Stage<S>
      width={960}
      height={540}
      compact={{ below: 700, width: 358, height: 520 }}
      fill
      initial={still ? DONE : START}
      poster={DONE}
      script={still ? undefined : run}
      play="once"
      cursor={{ at: { wide: { x: 800, y: 250 }, compact: { x: 280, y: 280 } } }}
      className="scene mail-scene"
    >
      {(s, _rect, layout) => (
        <Window url="relay.a6n.ai/mail" className="sc-win">
          <div className="sc-app">
            {layout === 'wide' && <Side on="Inbox" />}
            <div className="sc-main">
              <div className="sc-mail">
                <div className="sc-threads">
                  <div className="sc-box">
                    <Mail />
                    support@northwind.test
                  </div>
                  <div className="sc-thread" data-on>
                    <div className="sc-line">
                      <span className="sc-who">Mia Laurent</span>
                      <span>{s.sent ? '10:58' : '10:39'}</span>
                    </div>
                    <div className="sc-preview">
                      <span data-on={!s.sent || undefined}>Can you send it to 12 Quay Street?</span>
                      <span data-on={(s.sent && !s.thanks) || undefined}>You: {REPLY}</span>
                      <span data-on={s.thanks || undefined}>{THANKS}</span>
                    </div>
                  </div>
                  {OTHERS.map(([who, line, at]) => (
                    <div key={who} className="sc-thread">
                      <div className="sc-line">
                        <span className="sc-who">{who}</span>
                        <span>{at}</span>
                      </div>
                      <div className="sc-preview">
                        <span data-on>{line}</span>
                      </div>
                    </div>
                  ))}
                </div>
                <div className="sc-talk">
                  <header>
                    <span className="sc-who">Can I change the delivery address?</span>
                    {layout === 'wide' && <span className="sc-faint">mia@harbor.test</span>}
                  </header>
                  <div className="sc-feed">
                    <div className="sc-say">
                      <p>Hello, I typed my old address. Can you send order 4185 to 12 Quay Street instead?</p>
                      <span className="sc-by">Mia Laurent, 10:39</span>
                    </div>
                    <Collapse open={s.sent} reveal="drop" from="below">
                      <div className="sc-say" data-mine>
                        <p>{REPLY}</p>
                        <span className="sc-by">You, 10:58</span>
                      </div>
                    </Collapse>
                    <Collapse open={s.thanks} reveal="drop" from="below">
                      <div className="sc-say">
                        <p>{THANKS}</p>
                        <span className="sc-by">Mia Laurent, 10:58</span>
                      </div>
                    </Collapse>
                  </div>
                  <div className="sc-composer" data-focus={s.focus || undefined}>
                    <div className="sc-draft" data-target="draft" data-cursor="ibeam">
                      <span className="sc-hint" data-on={(!s.focus && !s.draft) || undefined}>
                        Write a reply
                      </span>
                      {s.draft}
                      {s.focus && <span className="sc-caret" />}
                    </div>
                    <div className="sc-foot">
                      <span>From support@northwind.test</span>
                      <span className="sc-send" data-target="send" data-cursor="pointer" data-ready={s.draft ? '' : undefined}>
                        Send reply
                      </span>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </Window>
      )}
    </Stage>
  )
}
