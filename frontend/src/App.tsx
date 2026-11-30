import { RouterProvider } from "react-router";
import { router } from "./app/routes";
import { AuthProvider } from "./lib/auth";
import { SavedProvider } from "./lib/hooks";

export default function App() {
  return (
    <AuthProvider>
      <SavedProvider>
        <RouterProvider router={router} />
      </SavedProvider>
    </AuthProvider>
  );
}
