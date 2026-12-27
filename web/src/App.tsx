import { useLayoutEffect } from 'react'
import { Link, Route, Routes, useLocation } from 'react-router'
import { Notice } from './components/Notice'
import { useStage } from './components/Stage'
import { TopBar } from './components/TopBar'
import { Home } from './pages/Home'
import { Commit } from './pages/repository/Commit'
import { Compare } from './pages/repository/Compare'
import { Files } from './pages/repository/Files'
import { History } from './pages/repository/History'
import { Questions } from './pages/repository/Questions'
import { Repository } from './pages/repository/Repository'

export function App() {
  const { pathname } = useLocation()
  const stage = useStage()
  useLayoutEffect(() => {
    const distance = window.scrollY
    window.scrollTo(0, 0)
    stage.scrolled(distance)
  }, [pathname, stage])

  return (
    <Routes>
      <Route path="/" element={<Home />} />
      <Route path="/repositorios/:id" element={<Repository />}>
        <Route index element={<Questions />} />
        <Route path="commits" element={<History />} />
        <Route path="commits/:hash" element={<Commit />} />
        <Route path="arquivos" element={<Files />} />
        <Route path="comparar" element={<Compare />} />
      </Route>
      <Route
        path="*"
        element={
          <>
            <TopBar />
            <main className="page">
              <Notice title="Esta página não existe">
                <Link to="/">Ver os repositórios</Link>
              </Notice>
            </main>
          </>
        }
      />
    </Routes>
  )
}
