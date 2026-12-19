import assert from "node:assert/strict";
import Fastify from "fastify";
import { registerModuleRoutes } from "../src/modules/community/routes.ts";

const app = Fastify();
try {
  registerModuleRoutes(app, {
    pool: null,
    isDatabaseReady: () => false,
    replication: { register: () => {} },
  });
  await app.ready();
  const expectedRoutes = [
    ["GET", "/api/groups"],
    ["POST", "/api/groups"],
    ["POST", "/api/groups/:id/duplicate"],
    ["GET", "/api/groups/views"],
    ["POST", "/api/groups/views"],
    ["PATCH", "/api/groups/views/:id"],
    ["DELETE", "/api/groups/views/:id"],
    ["GET", "/api/groups/tags"],
    ["POST", "/api/groups/tags"],
    ["PUT", "/api/groups/tags/:tagId"],
    ["DELETE", "/api/groups/tags/:tagId"],
    ["PUT", "/api/groups/:groupId/tags"],
    ["GET", "/api/groups/types"],
    ["POST", "/api/groups/types"],
    ["PATCH", "/api/groups/types/:id"],
    ["GET", "/api/groups/types/:id/roles"],
    ["POST", "/api/groups/types/:id/roles"],
    ["PATCH", "/api/groups/types/:id/roles/:roleId"],
    ["GET", "/api/groups/categories"],
    ["POST", "/api/groups/categories"],
    ["PUT", "/api/groups/categories/:categoryId"],
    ["DELETE", "/api/groups/categories/:categoryId"],
    ["PUT", "/api/groups/:groupId/category"],
    ["PUT", "/api/groups/bulk-category"],
    ["GET", "/api/groups/audiences"],
    ["POST", "/api/groups/audiences"],
    ["PUT", "/api/groups/audiences/:id"],
    ["DELETE", "/api/groups/audiences/:id"],
    ["PUT", "/api/groups/audiences/order"],
    ["GET", "/api/groups/favorites"],
    ["PUT", "/api/groups/:groupId/favorite"],
    ["GET", "/api/groups/info-fields"],
    ["POST", "/api/groups/info-fields"],
    ["PATCH", "/api/groups/info-fields/:id"],
    ["GET", "/api/groups/:id/info-fields"],
    ["PUT", "/api/groups/:id/info-fields"],
    ["PUT", "/api/groups/:groupId/audiences"],
    ["PUT", "/api/groups/bulk-audiences"],
  ];
  for (const [method, url] of expectedRoutes) {
    assert.equal(app.hasRoute({ method, url }), true, `${method} ${url} is registered`);
  }
  console.log("Community group directory, duplication, catalog, favorites, group information and saved-view routes are registered.");
} finally {
  await app.close();
}
