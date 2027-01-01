import { stateManager } from '../core/stateManager.js';

export function initQuickSearch() {
    const root = document.getElementById('quick-search');
    const input = document.getElementById('quick-search-input');
    const results = document.getElementById('quick-search-results');
    if (!root || !input || !results) return;

    const modelsConfigPromise = fetch('./config/models.json')
        .then((response) => response.ok ? response.json() : null)
        .catch(() => null);
    let activeIndex = -1;

    function closeResults() {
        results.hidden = true;
        results.replaceChildren();
        input.setAttribute('aria-expanded', 'false');
        input.removeAttribute('aria-activedescendant');
        activeIndex = -1;
    }

    function visibleButtons() {
        return [...document.querySelectorAll('button')].filter((button) => {
            if (root.contains(button) || button.disabled) return false;
            if (button.closest('#model-list-container, #param-list-container')) return false;
            if (button.matches('#btn-model-menu, #btn-param-menu')) return false;
            if (!button.getClientRects().length) return false;
            const style = window.getComputedStyle(button);
            return style.visibility !== 'hidden' && style.display !== 'none';
        });
    }

    function getSearchItems(config) {
        const items = [];

        if (stateManager.activeMode === 'modelViewer' && config) {
            Object.values(config.models || {}).forEach((model) => {
                if (model.hidden || !model.category) return;
                items.push({
                    id: `model-${model.id}`,
                    label: model.displayName || model.name || model.id,
                    detail: `${model.category} model`,
                    searchText: `${model.id} ${model.resolution || ''}`,
                    activate: () => selectModel(model)
                });
            });

            const supported = new Set(config.models?.[stateManager.activeModel]?.supported_params || []);
            Object.values(config.parameters || {}).forEach((param) => {
                if (!param.id || !param.category || !supported.has(param.id)) return;
                items.push({
                    id: `param-${param.id}`,
                    label: param.name || param.id,
                    detail: `${param.category} parameter`,
                    searchText: `${param.id} ${param.subcategory || ''} ${param.unit || ''}`,
                    activate: () => selectParameter(param)
                });
            });
        }

        visibleButtons().forEach((button, index) => {
            const label = (button.getAttribute('aria-label') || button.title || button.innerText || button.textContent || '').trim().replace(/\s+/g, ' ');
            if (!label) return;
            items.push({
                id: `control-${index}`,
                label,
                detail: 'Control',
                searchText: `${button.title || ''} ${button.dataset.mode || ''}`,
                activate: () => button.click()
            });
        });

        return items;
    }

    function selectModel(model) {
        const categoryButton = [...document.querySelectorAll('#model-category-bar .model-cat-pill')]
            .find((button) => button.dataset.category?.toLowerCase() === model.category.toLowerCase());
        if (categoryButton) categoryButton.click();

        const modelButton = [...document.querySelectorAll('#model-list-container [data-model-id]')]
            .find((button) => button.dataset.modelId === model.id);
        if (modelButton) modelButton.click();
    }

    function selectParameter(param) {
        const categoryButton = [...document.querySelectorAll('.param-cat-pill')]
            .find((button) => button.dataset.category?.toLowerCase() === param.category.toLowerCase());
        if (categoryButton) categoryButton.click();

        const paramButton = [...document.querySelectorAll('#param-list-container [data-param-id]')]
            .find((button) => button.dataset.paramId === param.id);
        if (paramButton) paramButton.click();
    }

    function setActiveResult(index) {
        const buttons = [...results.querySelectorAll('.quick-search-result')];
        if (!buttons.length) return;
        activeIndex = (index + buttons.length) % buttons.length;
        buttons.forEach((button, buttonIndex) => {
            const active = buttonIndex === activeIndex;
            button.setAttribute('aria-selected', String(active));
            if (active) {
                input.setAttribute('aria-activedescendant', button.id);
                button.scrollIntoView({ block: 'nearest' });
            }
        });
    }

    function renderResults(items, query) {
        results.replaceChildren();
        activeIndex = -1;
        const terms = query.toLowerCase().split(/\s+/).filter(Boolean);
        const matches = items
            .map((item) => {
                const searchable = `${item.label} ${item.detail} ${item.searchText || ''}`.toLowerCase();
                if (!terms.every((term) => searchable.includes(term))) return null;
                const label = item.label.toLowerCase();
                const score = label === query.toLowerCase() ? 0 : label.startsWith(query.toLowerCase()) ? 1 : label.includes(query.toLowerCase()) ? 2 : 3;
                return { ...item, score };
            })
            .filter(Boolean)
            .sort((a, b) => a.score - b.score || a.label.localeCompare(b.label))
            .slice(0, 10);

        if (!matches.length) {
            const empty = document.createElement('div');
            empty.className = 'quick-search-empty';
            empty.textContent = 'No matching models, parameters, or controls';
            results.appendChild(empty);
        } else {
            matches.forEach((item, index) => {
                const button = document.createElement('button');
                button.type = 'button';
                button.id = `quick-search-option-${index}`;
                button.className = 'quick-search-result';
                button.setAttribute('role', 'option');
                button.setAttribute('aria-selected', 'false');

                const label = document.createElement('span');
                label.className = 'quick-search-result-label';
                label.textContent = item.label;

                const detail = document.createElement('span');
                detail.className = 'quick-search-result-detail';
                detail.textContent = item.detail;

                button.append(label, detail);
                button.addEventListener('click', () => {
                    closeResults();
                    input.value = '';
                    item.activate();
                });
                results.appendChild(button);
            });
        }

        results.hidden = false;
        input.setAttribute('aria-expanded', 'true');
    }

    input.addEventListener('input', async () => {
        const query = input.value.trim();
        if (!query) {
            closeResults();
            return;
        }

        const config = await modelsConfigPromise;
        if (input.value.trim() !== query) return;
        renderResults(getSearchItems(config), query);
    });

    input.addEventListener('keydown', (event) => {
        if (event.key === 'Escape') {
            closeResults();
            input.blur();
        } else if (event.key === 'ArrowDown' && !results.hidden) {
            event.preventDefault();
            setActiveResult(activeIndex + 1);
        } else if (event.key === 'ArrowUp' && !results.hidden) {
            event.preventDefault();
            setActiveResult(activeIndex < 0 ? results.children.length - 1 : activeIndex - 1);
        } else if (event.key === 'Enter' && !results.hidden) {
            event.preventDefault();
            const options = results.querySelectorAll('.quick-search-result');
            options[activeIndex < 0 ? 0 : activeIndex]?.click();
        }
    });

    document.addEventListener('click', (event) => {
        if (!root.contains(event.target)) closeResults();
    });
}