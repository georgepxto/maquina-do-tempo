import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useState, type FormEvent } from 'react'
import { useNavigate } from 'react-router'
import { api } from '../api'

export function ImportForm() {
  const client = useQueryClient()
  const navigate = useNavigate()
  const [url, setUrl] = useState('')
  const importRepo = useMutation({
    mutationFn: api.importRepo,
    onSuccess: (repo) => {
      client.setQueryData(['repo', repo.id], repo)
      client.invalidateQueries({ queryKey: ['repos'] })
      navigate(`/repositorios/${repo.id}`)
    },
  })

  function submit(event: FormEvent) {
    event.preventDefault()
    importRepo.mutate(url.trim())
  }

  return (
    <form className="import" onSubmit={submit} noValidate>
      <label htmlFor="url" className="visually-hidden">
        Endereço de um repositório público no GitHub
      </label>
      <div className="import-box">
        <input
          id="url"
          type="url"
          value={url}
          placeholder="https://github.com/dono/nome"
          aria-describedby="url-error"
          aria-invalid={importRepo.isError}
          autoComplete="off"
          spellCheck={false}
          onChange={(event) => {
            setUrl(event.target.value)
            importRepo.reset()
          }}
        />
        <button type="submit" className="primary" disabled={importRepo.isPending}>
          Importar
        </button>
      </div>
      <p id="url-error" className="field-error" aria-live="polite">
        {importRepo.error?.message}
      </p>
    </form>
  )
}
