import { clientFor } from "../do/client";
import type { Env } from "../env";
import type { TopicInput, TopicPatch, TopicView } from "../shared/topics";
import { getApp } from "./apps";
import { audit, owned, type Principal } from "./principal";

export async function listTopics(env: Env, p: Principal, appId: string): Promise<TopicView[]> {
  await getApp(env, p, appId);
  return clientFor(env, p.workspaceId).listTopics(p.workspaceId, appId);
}

// The app checks keep a topic of an app hidden from this reader hidden, and an app key to its own app.
async function visibleTopic(env: Env, p: Principal, id: string): Promise<TopicView> {
  const found = owned(p, await clientFor(env, p.workspaceId).getTopic(p.workspaceId, id));
  await getApp(env, p, found.appId);
  return found;
}

export async function createTopic(env: Env, p: Principal, appId: string, input: TopicInput): Promise<TopicView> {
  await getApp(env, p, appId);
  const topic = await clientFor(env, p.workspaceId).createTopic(p.workspaceId, appId, input);
  await audit(env, p, "topic.create", topic.id, { appId });
  return topic;
}

export async function updateTopic(env: Env, p: Principal, id: string, patch: TopicPatch): Promise<TopicView> {
  await visibleTopic(env, p, id);
  const topic = await clientFor(env, p.workspaceId).updateTopic(p.workspaceId, id, patch);
  await audit(env, p, "topic.update", id);
  return topic;
}

export async function deleteTopic(env: Env, p: Principal, id: string): Promise<void> {
  await visibleTopic(env, p, id);
  await clientFor(env, p.workspaceId).deleteTopic(p.workspaceId, id);
  await audit(env, p, "topic.delete", id);
}
