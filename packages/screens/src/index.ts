// The screens: everything the owner sees and does. A composition root renders <App /> inside the provider.
// StoreProvider is given an engine (docs/architecture.md, the engine port) and keeps only what is on screen:
// everything about the projects is read from that engine and changed by sending it commands.
export { App } from "./App";
export { StoreProvider } from "./state/store";
