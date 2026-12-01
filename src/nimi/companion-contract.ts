import { z } from "zod";

export const companionId = "dyad.workspace";
export const listProjects = z.strictObject({});
export const selectProject = z.strictObject({
  projectId: z.number().int().positive(),
});
export const planProject = selectProject.extend({
  prompt: z.string().trim().min(1).max(8000),
});
export const readReply = selectProject.extend({
  chatId: z.number().int().positive(),
  messageId: z.number().int().positive().optional(),
  offset: z.number().int().nonnegative().default(0),
});
export const replyChunk = z.strictObject({
  messageId: z.number().int().positive().nullable(),
  bytesBase64: z.string(),
  nextOffset: z.number().int().positive().nullable(),
});
const project = z.strictObject({ id: z.number().int(), name: z.string() });
const chat = z.strictObject({
  id: z.number().int(),
  title: z.string().nullable(),
});
export const projectList = z.strictObject({ projects: z.array(project) });
export const chatList = z.strictObject({ chats: z.array(chat) });
export const savedPlan = z.strictObject({
  chatId: z.number().int(),
  text: z.string(),
});

function operation(
  name: string,
  title: string,
  description: string,
  effect: "read" | "write",
  input: z.ZodObject,
  output: z.ZodObject,
) {
  return {
    name,
    displayName: title,
    description,
    effect,
    inputSchemaJson: JSON.stringify(z.toJSONSchema(input)),
    outputSchemaJson: JSON.stringify(z.toJSONSchema(output)),
    supportsCancel: false,
    retryPolicy: "none",
  };
}
export const companionOperations = [
  operation(
    "dyad.projects.list",
    "List projects",
    "Read the names of projects in this Dyad profile.",
    "read",
    listProjects,
    projectList,
  ),
  operation(
    "dyad.chats.list",
    "List project chats",
    "Read the most recent chat titles in one selected project.",
    "read",
    selectProject,
    chatList,
  ),
  operation(
    "dyad.chats.read_reply",
    "Read a saved reply",
    "Read the latest assistant reply in a chat of the selected project. Model transcripts, credentials and attachments are excluded.",
    "read",
    readReply,
    replyChunk,
  ),
  operation(
    "dyad.plan.create",
    "Save a project plan",
    "Send a brief and the project name to the configured text model and save its plan as a new chat in this project.",
    "write",
    planProject,
    savedPlan,
  ),
];
