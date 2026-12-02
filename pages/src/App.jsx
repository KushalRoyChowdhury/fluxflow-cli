import { lazy, Suspense } from 'react'
import { Routes, Route, Navigate } from 'react-router-dom'
import DocLayout from './components/DocLayout'

// Each page loads as its own small chunk, fetched on demand per route.
const Introduction = lazy(() => import('./pages/Introduction'))
const GettingStarted = lazy(() => import('./pages/GettingStarted'))
const StartupArgs = lazy(() => import('./pages/StartupArgs'))
const AppCommands = lazy(() => import('./pages/AppCommands'))
const StableModels = lazy(() => import('./pages/StableModels'))
const ApiKeys = lazy(() => import('./pages/ApiKeys'))
const Architecture = lazy(() => import('./pages/Architecture'))
const Tools = lazy(() => import('./pages/Tools'))
const Parser = lazy(() => import('./pages/Parser'))

function App() {
    return (
        <Suspense fallback={<div className="page-loading">Loading…</div>}>
            <Routes>
                <Route element={<DocLayout />}>
                    <Route index element={<Introduction />} />
                    <Route path="getting-started" element={<GettingStarted />} />
                    <Route path="startup-args" element={<StartupArgs />} />
                    <Route path="app-commands" element={<AppCommands />} />
                    <Route path="models" element={<StableModels />} />
                    <Route path="api-keys" element={<ApiKeys />} />
                    <Route path="architecture" element={<Architecture />} />
                    <Route path="tools" element={<Tools />} />
                    <Route path="parser" element={<Parser />} />
                    <Route path="*" element={<Navigate to="/" replace />} />
                </Route>
            </Routes>
        </Suspense>
    )
}

export default App
