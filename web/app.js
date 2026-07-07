// Entry point: wires the sidebar controls and loads the initial data. The rest
// of the UI lives in ./js/* modules.
import { $ } from "./js/dom.js";
import { loadServers } from "./js/sidebar.js";
import { loadPlugins, openManagePlugins } from "./js/plugins.js";
import { openManageServers } from "./js/servers-admin.js";

$("#reload").onclick = () => {
  loadServers();
  loadPlugins();
};
$("#manage-servers").onclick = openManageServers;
$("#manage-plugins").onclick = openManagePlugins;
loadServers();
loadPlugins();
