import { Link, Route, Routes } from 'react-router'
import { Notice } from './components/Notice'
import { Home } from './pages/Home'
import { Repository } from './pages/Repository'

export function App() {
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
