import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { createBrowserRouter, RouterProvider } from 'react-router-dom'
import './app.css'
import { Shell } from './components/Shell'
import { AboutPage } from './pages/About'
import { AreaPage } from './pages/Area'
import { AreasPage } from './pages/Areas'
import { ListingPage } from './pages/Listing'
import { NotFound } from './pages/NotFound'
import { SafetyPage } from './pages/Safety'
import { SavedPage } from './pages/Saved'
import { SearchPage } from './pages/Search'

const router = createBrowserRouter([
  {
    element: <Shell />,
    children: [
      { path: '/', element: <SearchPage /> },
      { path: '/l/:id', element: <ListingPage /> },
      { path: '/areas', element: <AreasPage /> },
      { path: '/areas/:slug', element: <AreaPage /> },
      { path: '/safety', element: <SafetyPage /> },
      { path: '/saved', element: <SavedPage /> },
      { path: '/about', element: <AboutPage /> },
      { path: '*', element: <NotFound /> },
    ],
  },
])

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <RouterProvider router={router} />
  </StrictMode>,
)
