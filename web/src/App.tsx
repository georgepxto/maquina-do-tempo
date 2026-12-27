import { useLayoutEffect } from 'react'
import { Link, Route, Routes, useLocation } from 'react-router'
import { Notice } from './components/Notice'
import { Home } from './pages/Home'
import { Repository } from './pages/Repository'

export function App() {
  const { pathname } = useLocation()
  useLayoutEffect(() => {
    window.scrollTo(0, 0)
  }, [pathname])

  return (
    <Routes>
      <Route path="/" element={<Home />} />
      <Route path="/repositorios/:id" element={<Repository />} />
      <Route
        path="*"
        element={
          <main className="page">
            <Notice title="Esta página não existe">
              <Link to="/">Ver os repositórios</Link>
            </Notice>
          </main>
        }
      />
    </Routes>
  )
}
