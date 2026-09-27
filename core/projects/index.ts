// ProjectLoader — экспортируем всё, кроме deleteProject
export {
    listProjectFiles,
    loadProject,
    saveProject,
    projectExists,
    type ProjectFileInfo,
    type ProjectLoadError,
    type ListProjectsResult,
} from './ProjectLoader'

// ProjectService — экспортируем всё, включая deleteProject
export {
    listProjects,
    loadProjectForEditing,
    createProject,
    saveProjectWithMeta,
    deleteProject,
    exists,
    findMissingProfileRefs,
    type ResolvedProject,
    type LoadProjectResult,
    type LoadProjectError,
} from './ProjectService'

// ProjectPackager — упаковка и распаковка пакетов проекта
export {
    packProject,
    unpackProject,
} from './ProjectPackager'