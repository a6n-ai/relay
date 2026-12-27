/** A kind of email people can turn on or off, such as "Weekly menu". It belongs to one app. */
export type TopicView = {
  id: string;
  appId: string;
  name: string;
  description: string;
  /** True: everyone gets it until they turn it off. False: only people who turn it on. Fixed once created. */
  defaultOn: boolean;
  /** False: the unsubscribe page shows it only to people already getting it. */
  isPublic: boolean;
  createdAt: number;
  updatedAt: number;
};
export type TopicInput = Pick<TopicView, "name" | "description" | "defaultOn" | "isPublic">;
export type TopicPatch = Partial<Pick<TopicView, "name" | "description" | "isPublic">>;

/** Stop everything from the sending domain, take that stop back, or the ids of the topics left on. */
export type PreferenceChange = "stop" | "return" | string[];

/** What the page behind an unsubscribe link shows. It holds no address and no name, because links get forwarded. */
export type PreferenceView = {
  appId: string;
  topics: { id: string; name: string; description: string; subscribed: boolean }[];
  /** Why no marketing reaches them at all: their own stop, a block the page cannot lift, or null. */
  stopped: "person" | "blocked" | null;
  canUndo: boolean;
};
