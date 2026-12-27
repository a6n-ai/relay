import { createServerFn } from "@tanstack/react-start";
import { env } from "cloudflare:workers";
import { z } from "zod";
import { id } from "../services/schemas";
import { createTopic, deleteTopic, listTopics, updateTopic } from "../services/topics";
import { read, run } from "./guard";
import { READ, WRITE } from "./needs";
import { topicInput, topicPatch, validate } from "./schemas";

const VIEW = READ("campaign", "read");
const EDIT = WRITE("campaign", "write");

export const fetchTopics = createServerFn({ method: "GET" })
  .validator(validate(z.object({ appId: id })))
  .handler(({ data }) => read(VIEW, (p) => listTopics(env, p, data.appId)));

export const createTopicFn = createServerFn({ method: "POST" })
  .validator(validate(z.object({ appId: id, topic: topicInput })))
  .handler(({ data }) => run(EDIT, (p) => createTopic(env, p, data.appId, data.topic)));

export const updateTopicFn = createServerFn({ method: "POST" })
  .validator(validate(z.object({ id, patch: topicPatch })))
  .handler(({ data }) => run(EDIT, (p) => updateTopic(env, p, data.id, data.patch)));

export const deleteTopicFn = createServerFn({ method: "POST" })
  .validator(validate(z.object({ id })))
  .handler(({ data }) => run(EDIT, (p) => deleteTopic(env, p, data.id)));
