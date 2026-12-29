import {describe,it,expect,vi} from "vitest";
vi.mock("../prisma",()=>({prisma:{user:{findMany:vi.fn(),count:vi.fn()}}}));
import {prisma} from "../prisma";
import {listCoachDirectory} from "./coach-directory";
describe("directory",()=>{it("filters private and inactive coaches and shares pagination filter",async()=>{
  prisma.user.findMany.mockResolvedValue([{id:"a",coachName:"A",createdAt:new Date("2026-01-01T00:00:00Z")}]);prisma.user.count.mockResolvedValue(1);
  expect(await listCoachDirectory("A",24,0)).toEqual({coaches:[{slug:"~a",coachName:"A",memberSince:"2026-01-01T00:00:00.000Z"}],total:1,limit:24,offset:0});
  const args=prisma.user.findMany.mock.calls[0][0];expect(args.where).toMatchObject({valid:true,privateProfile:false,deletedAt:null,role:{not:"ai"}});expect(prisma.user.count).toHaveBeenCalledWith({where:args.where});
});});
