import type {FastifyInstance,FastifyReply,FastifyRequest} from "fastify";
import type {AuthenticatedUser} from "@smart-church/contracts";
import type {Pool,PoolClient} from "pg";
import {validatePrivacyConsentBrowserSession} from "./privacy-consent.js";

type Db=Pick<PoolClient,"query">;
type Settings={enabled:boolean;revision:number;updatedAt:string|null};
type Context={
  getDatabase:()=>{pool:Pool;installationId:string}|null;
  currentBrowserUser:(request:FastifyRequest)=>Promise<AuthenticatedUser|null>;
  browserSessionHash:(request:FastifyRequest)=>string|null;
  validateMutation:(request:FastifyRequest,reply:FastifyReply)=>boolean;
};

const policies = {
  "privacy-notice": "installation_privacy_notice_settings",
  "people-map": "installation_people_map_settings",
} as const;

export function registerPrivacySwitches(app: FastifyInstance, context: Context) {
  for (const key of Object.keys(policies) as Array<keyof typeof policies>) {
    const route = "/api/admin/" + key;
    const table = policies[key];
    async function readSettings(db:Db,installationId:string):Promise<Settings>{
      const {rows:[row]}=await db.query<{enabled:boolean;revision:number;updated_at:Date}>(
        `SELECT enabled,revision,updated_at FROM ${table} WHERE installation_id=$1`,[installationId]);
      return row?{enabled:row.enabled,revision:row.revision,updatedAt:row.updated_at.toISOString()}:{enabled:false,revision:0,updatedAt:null};
    }

    async function admin(request:FastifyRequest,reply:FastifyReply){
      reply.header("Cache-Control","no-store");
      const store=context.getDatabase(),hash=context.browserSessionHash(request);
      if(!store){reply.code(503).send({error:"Privacy settings are unavailable."});return null;}
      const user=hash?await context.currentBrowserUser(request):null;
      if(!hash||!user||user.isServiceUser||user.mustChangePassword||user.confidentialityRequired
          ||(user.role!=="server_admin"&&!user.serverPermissions.includes("server_manage"))){
        reply.code(403).send({error:"A current administrator browser session is required."});return null;
      }
      return {...store,hash,user};
    }
    app.get(route,async(request,reply)=>{
      const state=await admin(request,reply);
      if(!state)return reply;
      return readSettings(state.pool,state.installationId);
    });
    app.put<{Body:{enabled:boolean;expectedRevision:number}}>(route,{
      schema:{body:{type:"object",additionalProperties:false,required:["enabled","expectedRevision"],properties:{
        enabled:{type:"boolean"},expectedRevision:{type:"integer",minimum:0,maximum:2147483647},
      }}},
    },async(request,reply)=>{
      const state=await admin(request,reply);
      if(!state||!context.validateMutation(request,reply))return reply;
      const client=await state.pool.connect();
      try{
        await client.query("BEGIN");
        await client.query("SELECT id FROM installations WHERE id=$1 AND is_current FOR UPDATE",[state.installationId]);
        if(!await validatePrivacyConsentBrowserSession(client,state.user.id,state.hash,true)){
          await client.query("ROLLBACK");return reply.code(403).send({error:"A current administrator browser session is required."});
        }
        const prior=await readSettings(client,state.installationId);
        if(prior.revision!==request.body.expectedRevision){
          await client.query("ROLLBACK");return reply.code(409).send({error:"Settings changed. Reload before saving."});
        }
        if(prior.enabled!==request.body.enabled){
          if(prior.revision===2147483647){await client.query("ROLLBACK");return reply.code(409).send({error:"Settings cannot be revised further."});}
          await client.query(
            `INSERT INTO ${table}(installation_id,enabled,revision)
              VALUES($1,$2,$3) ON CONFLICT(installation_id) DO UPDATE
              SET enabled=EXCLUDED.enabled,revision=EXCLUDED.revision,updated_at=clock_timestamp()`,
            [state.installationId,request.body.enabled,prior.revision+1]);
        }
        const settings=await readSettings(client,state.installationId);
        await client.query("COMMIT");return settings;
      }catch(error){await client.query("ROLLBACK");throw error;}finally{client.release();}
    });
  }
}
