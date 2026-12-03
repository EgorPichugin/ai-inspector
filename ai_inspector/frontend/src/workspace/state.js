import { shallowReactive } from "vue";

export const ui = shallowReactive({
  tab: "bim",
  projects: [],
  projectId: null,
  chatId: null,
  messages: [],
  draft: "",
  results: [],
  hasChat: false,
  inspections: [],
  captures: [],
  inspectionMessage: "",
});
export const actions = {};
