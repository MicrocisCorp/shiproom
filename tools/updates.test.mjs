import { expect,it,vi } from "vitest";
import {EventEmitter} from "node:events";
import api from "../apps/desktop/electron/updates.cjs";
const optional={latest:"0.10.0",minimum:"0.0.0",reason:""};
function setup(cache,network=optional){
 const driver=Object.assign(new EventEmitter(),{setFeedURL:vi.fn(),quitAndInstall:vi.fn(),checkForUpdates:vi.fn(async()=>({isUpdateAvailable:true,updateInfo:{version:"0.10.0"}})),downloadUpdate:vi.fn(async()=>{})});
 const save=vi.fn(),prepare=vi.fn(async()=>true),fetchPolicy=vi.fn(async()=>network);
 return {driver,save,prepare,fetchPolicy,c:api.controller({installed:"0.9.9",root:"https://example.test/updates/darwin-arm64",read:()=>cache,save,fetchPolicy,driver,prepare,notify:vi.fn()})};
}
it("offers updates without downloading or restarting until asked",async()=>{
 const {c,driver,prepare}=setup(); expect((await c.check()).phase).toBe("available");expect(driver.downloadUpdate).not.toHaveBeenCalled();
 await Promise.all([c.download(),c.download()]);expect(driver.downloadUpdate).toHaveBeenCalledTimes(1);expect(c.state().phase).toBe("ready");
 expect(driver.quitAndInstall).not.toHaveBeenCalled();prepare.mockResolvedValueOnce(false);await c.install();expect(c.state().phase).toBe("ready");
 await c.install();expect(driver.quitAndInstall).toHaveBeenCalledTimes(1);
});
it("keeps a known mandatory floor offline and accepts an operator rollback",async()=>{
 const {c,fetchPolicy}=setup({...optional,minimum:"0.10.0",reason:"Critical bug fix"});expect(c.state().required).toBe(true);
 fetchPolicy.mockRejectedValueOnce(Error("offline"));await c.check();expect(c.state().required).toBe(true);
 await c.check();expect(c.state().required).toBe(false);
});
it("rejects invalid metadata and recovers from a failed download",async()=>{
 const {c,driver}=setup();await c.check();driver.checkForUpdates.mockResolvedValueOnce({isUpdateAvailable:true,updateInfo:{version:"0.9.8"}});
 await c.download();expect(c.state().issue).toMatch(/failed/);expect(driver.downloadUpdate).not.toHaveBeenCalled();expect(driver.quitAndInstall).not.toHaveBeenCalled();
 driver.downloadUpdate.mockRejectedValueOnce(Error("signature invalid"));await c.download();expect(c.state().phase).toBe("available");await c.download();expect(c.state().phase).toBe("ready");
 expect(()=>api.policy({...optional,minimum:"9.0.0"})).toThrow();expect(()=>api.policy({...optional,latest:"../../elsewhere"})).toThrow();
});
