import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { RouterProvider } from '@tanstack/react-router';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { TooltipProvider } from './components/shadcn/tooltip';
import { ToastProvider } from './components/ui';
import '@fontsource-variable/plus-jakarta-sans';
import '@fontsource-variable/geist-mono';
import '@fontsource-variable/roboto';
import './index.css';
import { router } from './router';
import { applyAccent, applyGlass, applyTheme } from './lib/theme';

applyTheme();
applyAccent();
applyGlass();

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 15_000,
      refetchOnWindowFocus: true,
      // Signed-out or no-access answers will not change by asking again.
      retry: (count, err) => count < 2 && ![401, 403, 404].includes((err as { status?: number }).status ?? 0),
    },
  },
});

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <TooltipProvider delayDuration={400}>
        <ToastProvider>
          <RouterProvider router={router} />
        </ToastProvider>
      </TooltipProvider>
    </QueryClientProvider>
  </StrictMode>,
);
