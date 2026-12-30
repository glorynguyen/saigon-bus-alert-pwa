import { proxyEbms } from "../_lib/ebms.js";

export function onRequestGet() {
  return proxyEbms(
    "/businfo/getstopsinbounds/106/10.3/107.65/11.6",
    3600,
  );
}
