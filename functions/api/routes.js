import { proxyEbms } from "../_lib/ebms.js";

export function onRequestGet() {
  return proxyEbms("/businfo/getallroute", 3600);
}
