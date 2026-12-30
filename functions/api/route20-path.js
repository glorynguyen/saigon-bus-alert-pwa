import { proxyEbms } from "../_lib/ebms.js";

export function onRequestGet() {
  return proxyEbms("/businfo/getpathsbyvar/42/84", 3600);
}
