import { keepPageOnFilter, navigationDefaults } from "@foundry/navigation/router";
import { createRouter } from "@tanstack/react-router";
import { AppError } from "./components/page/denied-state";
import { routeTree } from "./routeTree.gen";

export function getRouter() {
  return keepPageOnFilter(createRouter({ ...navigationDefaults, routeTree, defaultErrorComponent: AppError }));
}
