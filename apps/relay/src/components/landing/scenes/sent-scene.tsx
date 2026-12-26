import { useCallback } from 'react'
import ChevronLeft from "lucide-react/icons/chevron-left";
import CircleCheck from "lucide-react/icons/circle-check";
import Search from "lucide-react/icons/search";
import { Stage } from './kit/stage'
import { Window } from './kit/window'
import { Collapse } from './kit/motion/Collapse'
import type { Act } from './kit/act'
import type { SceneProps } from '../scene-tile'
import { Side } from './side'
import './look.css'
import './sent-scene.css'

// "Did it go out?" Someone searches the Sent list for a customer, the list
// narrows to that person's mail, and the message itself says it was opened.
// Plays once and rests on the answer.

type S = { focus: boolean; q: string; open: boolean; events: number }

const START: S = { focus: false, q: '', open: false, events: 0 }
const DONE: S = { focus: false, q: 'mia', open: true, events: 3 }

const ROWS = [
  ['ines@brightside.test', 'Re: Wrong size in my order', 'Sent', '2m ago'],
  ['mia@harbor.test', 'Re: Can I change the delivery address?', 'Sent', '1h ago'],
  ['eli@harbor.test', 'Welcome aboard', 'Opened', '1h ago'],
  ['mia@harbor.test', 'Your receipt for order 4185', 'Opened', '3h ago'],
  ['noor@paperlane.test', 'Reset your password', 'Opened', '3h ago'],
  ['kai@harbor.test', 'Re: Do you ship to Norway?', 'Sent', '4h ago'],
  ['mia@harbor.test', 'Your sign-in code', 'Opened', '4h ago'],
  ['theo@oldmailbox.test', 'Your invoice for November', 'Sent', '5h ago'],
  ['mia@harbor.test', 'Your order has shipped', 'Opened', '2d ago'],
  ['mia@harbor.test', 'Your receipt for order 4127', 'Opened', '9d ago'],
  ['mia@harbor.test', 'Confirm your email address', 'Opened', '9d ago'],
  ['mia@harbor.test', 'Welcome aboard', 'Sent', '9d ago'],
  ['mia@harbor.test', 'Your sign-in code', 'Sent', '9d ago'],
] as const
const PICK = 3

const EVENTS = [
  ['Sent', '10:02'],
  ['Delivered', '10:02'],
  ['Opened', '10:41'],
] as const

async function script(a: Act<S>) {
  await a.wait(900)
  a.mark('search')
  await a.click('search')
  a.put({ focus: true })
  await a.wait(250)
  await a.type('q', 'mia', { interval: 130 })
  a.mark('narrow')
  await a.wait(1100)
  a.mark('open')
  await a.click('pick')
  a.put({ open: true, focus: false })
  await a.wait(450)
  a.mark('answer')
  for (let i = 1; i <= EVENTS.length; i++) {
    a.put({ events: i })
    await a.wait(280)
  }
  await a.move({ at: 'answer', x: 0.8, y: 0.5 }, { duration: 700 })
  await a.wait(1400)
}

export function SentScene({ still, onEnd }: SceneProps) {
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
      compact={{ below: 700, width: 358, height: 500 }}
      fill
      initial={still ? DONE : START}
      poster={DONE}
      script={still ? undefined : run}
      play="once"
      cursor={{ at: { wide: { x: 560, y: 330 }, compact: { x: 250, y: 330 } } }}
      className="scene sent-scene"
    >
      {(s, _rect, layout) => (
        <Window url="relay.a6n.ai/messages" className="sc-win">
          <div className="sc-app">
            {layout === 'wide' && <Side on="Sent" />}
            <div className="sc-main">
              <div className="sc-pane">
                <div className="sc-view" data-on={!s.open || undefined} style={{ ['--off' as string]: '-24px' }}>
                  <div className="sc-head">
                    <div className="sc-title">Sent</div>
                    <div className="sc-search" data-target="search" data-cursor="ibeam" data-focus={s.focus || undefined}>
                      <Search />
                      <span className="sc-hint" data-on={(!s.focus && !s.q) || undefined}>
                        From or to address
                      </span>
                      <span>{s.q}</span>
                      {s.focus && <span className="sc-caret" />}
                    </div>
                  </div>
                  {ROWS.map(([who, subject, status, when], i) => (
                    <Collapse key={i} open={who.startsWith(s.q)}>
                      <div className="sc-row" data-target={i === PICK ? 'pick' : undefined} data-cursor={i === PICK ? 'pointer' : undefined}>
                        <span className="sc-who">{who}</span>
                        <span className="sc-subject">{subject}</span>
                        <span className="sc-status" data-s={status}>
                          <CircleCheck />
                          {status}
                        </span>
                        <span className="sc-when">{when}</span>
                      </div>
                    </Collapse>
                  ))}
                </div>
                <div className="sc-view" data-on={s.open || undefined} style={{ ['--off' as string]: '24px' }}>
                  <div className="sc-crumb">
                    <ChevronLeft />
                    Sent
                  </div>
                  <div className="sc-subject-line">Your receipt for order 4185</div>
                  <div className="sc-message">
                    <div className="sc-letter">
                      <b>Thanks for your order, Mia</b>
                      We’re packing it now and will write again when it ships.
                      <div className="sc-item">
                        <span>Desk lamp, brass</span>
                        <span>€84.00</span>
                      </div>
                      <div className="sc-item">
                        <span>Delivery</span>
                        <span>€6.00</span>
                      </div>
                      <div className="sc-item" data-total>
                        <span>Total</span>
                        <span>€90.00</span>
                      </div>
                      <span className="sc-track">Track your order</span>
                    </div>
                    <div className="sc-facts">
                      <div className="sc-answer" data-target="answer">
                        <CircleCheck />
                        Opened
                      </div>
                      <div className="sc-to">by mia@harbor.test</div>
                      <div className="sc-events">
                        {EVENTS.map(([label, at], i) => (
                          <div key={label} className="sc-event" data-in={s.events > i || undefined}>
                            <span>{label}</span>
                            <span>{at}</span>
                          </div>
                        ))}
                      </div>
                      <div className="sc-from">
                        <span className="sc-faint">From</span>
                        <span>orders@northwind.test</span>
                        <span className="sc-faint">App</span>
                        <span>Shop</span>
                      </div>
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
