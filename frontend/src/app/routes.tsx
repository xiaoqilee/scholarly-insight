import { createBrowserRouter } from "react-router";
import { AppShell } from "./shell";
import { DiscoverPage } from "./pages/discover";
import { SearchPage } from "./pages/search";
import { CategoriesPage, CategoryPage } from "./pages/categories";
import { PaperPage } from "./pages/paper";
import { TrendingPage, HowItWorksPage } from "./pages/info";
import { SavedPage, HistoryPage } from "./pages/library";
import { AlertsPage } from "./pages/alerts";
import { DiscussionsPage, ThreadPage } from "./pages/forum";
import { SignInPage } from "./pages/signin";
import { EmptyState } from "./components";

export const router = createBrowserRouter([
  {
    path: "/",
    Component: AppShell,
    children: [
      { index: true, Component: DiscoverPage },
      { path: "search", Component: SearchPage },
      { path: "categories", Component: CategoriesPage },
      { path: "categories/:category", Component: CategoryPage },
      { path: "paper/*", Component: PaperPage }, // splat: old-style ids contain a slash (hep-ex/0307015)
      { path: "trending", Component: TrendingPage },
      { path: "saved", Component: SavedPage },
      { path: "history", Component: HistoryPage },
      { path: "alerts", Component: AlertsPage },
      { path: "discussions", Component: DiscussionsPage },
      { path: "discussions/:threadId", Component: ThreadPage },
      { path: "how-it-works", Component: HowItWorksPage },
      { path: "signin", Component: SignInPage },
      { path: "*", element: <EmptyState title="Page not found" text="That page does not exist." /> },
    ],
  },
]);
