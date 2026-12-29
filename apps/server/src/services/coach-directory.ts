import { prisma } from "../prisma";
export async function listCoachDirectory(search: string, limit: number, offset: number) {
  const where = { valid:true, privateProfile:false, deletedAt:null, role:{not:"ai"},
    ...(search ? { coachName:{ contains:search, ...(process.env.TEST_SQLITE === "1" ? {} : { mode:"insensitive" }) } } : {}) };
  const [rows,total] = await Promise.all([
    prisma.user.findMany({ where, select:{id:true,coachName:true,createdAt:true}, orderBy:[{coachName:"asc"},{id:"asc"}],take:limit,skip:offset }),
    prisma.user.count({where}),
  ]);
  return { coaches:(rows as Array<{id:string;coachName:string;createdAt:Date}>).map(r=>({slug:"~"+r.id,coachName:r.coachName,memberSince:r.createdAt.toISOString()})),total,limit,offset };
}
