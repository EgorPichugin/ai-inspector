import { createApp } from "vue";
import PrimeVue from "primevue/config";
import App from "./App.vue";
import { startWorkspace } from "./workspace/startWorkspace.js";

createApp(App).use(PrimeVue, { unstyled: true }).mount("#app");
startWorkspace();
