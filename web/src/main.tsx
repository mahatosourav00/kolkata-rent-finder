import { BulkPastePage } from './pages/BulkPaste'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { createBrowserRouter, RouterProvider } from 'react-router-dom'
import './app.css'
import { Shell } from './components/Shell'
import { AboutPage } from './pages/About'
import { AdminPage } from './pages/Admin'
import { AreaPage } from './pages/Area'
import { AreasPage } from './pages/Areas'
import { ListingPage } from './pages/Listing'
import { MinePage } from './pages/Mine'
import { NotFound } from './pages/NotFound'
import { PostPage } from './pages/Post'
import { SafetyPage } from './pages/Safety'
import { SavedPage } from './pages/Saved'
import { SearchPage } from './pages/Search'
import { SharePage } from './pages/Share'

const router = createBrowserRouter([
  {
    element: <Shell />,
    children: [
      { path: '/', element: <SearchPage /> },
      { path: '/l/:id', element: <ListingPage /> },
      { path: '/areas', element: <AreasPage /> },
      { path: '/areas/:slug', element: <AreaPage /> },
      { path: '/post', element: <PostPage /> },
      { path: '/post/many', element: <BulkPastePage /> },
      { path: '/share', element: <SharePage /> },
      { path: '/mine', element: <MinePage /> },
      { path: '/safety', element: <SafetyPage /> },
      { path: '/saved', element: <SavedPage /> },
      { path: '/about', element: <AboutPage /> },
      { path: '/admin', element: <AdminPage /> },
      { path: '*', element: <NotFound /> },
    ],
  },
])

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <RouterProvider router={router} />
  </StrictMode>,
)
