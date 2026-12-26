import { type ComponentType, lazy, Suspense, useCallback, useState } from "react";

/** What a scene is told: rest on its last frame, or play and say when it is over. */
export type SceneProps = { still: boolean; onEnd: () => void };

const scenes = {
  mail: lazy<ComponentType<SceneProps>>(() => import("./scenes/mail-scene").then((m) => ({ default: m.MailScene }))),
  sent: lazy<ComponentType<SceneProps>>(() => import("./scenes/sent-scene").then((m) => ({ default: m.SentScene }))),
};

/** A short scene from the console on a field of color. It plays once when it scrolls into view, and anyone can stop it. */
export function SceneTile({ scene, label }: { scene: keyof typeof scenes; label: string }) {
  const [run, setRun] = useState(0);
  const [state, setState] = useState<"playing" | "ended" | "stopped">("playing");
  const Scene = scenes[scene];
  const end = useCallback(() => setState("ended"), []);
  const playing = state === "playing";

  function toggle() {
    setState(playing ? "stopped" : "playing");
    setRun((n) => n + 1);
  }

  return (
    <figure className="scene-tile" data-scene={scene}>
      <div className="field" role="img" aria-label={label}>
        <div className="slot" aria-hidden inert>
          <Suspense fallback={null}>
            <Scene key={run} still={state === "stopped"} onEnd={end} />
          </Suspense>
        </div>
      </div>
      <figcaption>
        The Relay console, with example mail
        <button type="button" onClick={toggle}>
          {playing ? "Stop" : "Play again"}
          <span className="sr-only"> the {scene === "mail" ? "mailbox" : "Sent"} animation</span>
        </button>
      </figcaption>
    </figure>
  );
}
