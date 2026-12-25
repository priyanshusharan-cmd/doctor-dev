import { afterEach, describe, expect, it } from 'vitest';
import { runAnalysisPipeline } from '../services/pipeline';
import { cleanupFixtures, fixtureRepo } from '../tests/fixtures';
import type { AnalysisResult } from '../types';
import { regexToPath } from './djangoRoutes';
import { PythonAdapter } from './languages/python';
import { requiredImports } from './pythonDependencies';
import { readPythonManifests, requirementName } from './pythonManifests';

afterEach(cleanupFixtures);

const scan = (files: Record<string, string>): Promise<AnalysisResult> => runAnalysisPipeline(fixtureRepo(files), { analysisId: 'x', generateTests: false });
const dependencyTitles = (r: AnalysisResult): string[] => r.configHealth.issues.filter((i) => i.category === 'dependencies').map((i) => i.title);

describe('Python symbols', () => {
  it('reads multi-line signatures, nested owners, body ends, and complexity', () => {
    const file = 'class Cart:\n    """def fake(): pass"""\n\n    def total(\n        self,\n        items: list,\n        *,\n        tax=0,\n    ) -> int:\n        if items and tax:\n            return 1\n        return 0\n\n\nasync def fetch(url):\n    return url\n\n@router.get("/x")\n@cached\ndef handler():\n    pass\n';
    const { symbols, routes } = PythonAdapter.analyzeCode(fixtureRepo({ 'cart.py': file }), ['cart.py']);
    expect(symbols.map((s) => s.name)).toEqual(['Cart', 'Cart.total', 'fetch', 'handler']);
    expect(symbols[1]).toMatchObject({ kind: 'method', lineStart: 4, lineEnd: 12, paramCount: 2, complexity: 3 });
    expect(symbols[2]).toMatchObject({ kind: 'function', isAsync: true, paramCount: 1 });
    expect(symbols[3].importanceReasons).toContain('route handler');
    expect(routes.map((r) => `${r.method} ${r.path}`)).toEqual(['GET /x']);
  });
});

describe('Django routes', () => {
  it('turns regular expressions into paths', () => {
    expect(regexToPath('^users/(?P<pk>\\d+)/$')).toBe('users/<pk>/');
    expect(regexToPath('^(?:en/)?archive/\\d{4}/[a-z-]+\\.html$')).toMatch(/^archive\/<arg>/);
  });

  const project = {
    'manage.py': 'print(1)\n', 'requirements.txt': 'Django>=5\ndjangorestframework\n',
    'site_/__init__.py': '', 'site_/urls.py': 'from django.contrib import admin\nfrom django.urls import include, path\nfrom django.views.generic import TemplateView\nurlpatterns = [\n    path("admin/", admin.site.urls),\n    path("about/", TemplateView.as_view(template_name="a.html"), name="about"),\n    path("shop/", include("shop.urls")),\n]\n',
    'shop/__init__.py': '', 'shop/urls.py': 'from django.urls import path, re_path\nfrom rest_framework.routers import DefaultRouter\nfrom . import views\napp_name = "shop"\nrouter = DefaultRouter()\nrouter.register(r"items", views.ItemViewSet, basename="item")\nurlpatterns = [\n    path("<int:pk>/", views.OrderView.as_view(), name="order"),\n    path("pay/", views.pay, name="pay"),\n    re_path(\n        r"^export/"\n        r"(?P<kind>[a-z]+)/$", views.export),\n] + router.urls\n',
    'shop/views.py': 'from django.views import View\n\nclass OrderView(View):\n    def get(self, request, pk):\n        return 1\n\n    def delete(self, request, pk):\n        return 1\n\n\n@require_POST\ndef pay(request):\n    return 1\n\n\ndef export(request, kind):\n    return 1\n\n\nclass ItemViewSet(ReadOnlyModelViewSet):\n    pass\n',
    'shop/tests.py': 'class T(TestCase):\n    def test_order(self):\n        self.client.get(reverse("shop:order", args=[1]))\n\n    def test_pay(self):\n        self.client.post("/shop/pay/")\n',
  };

  it('follows include(), views, and routers, and matches tests by name and path', async () => {
    const result = await scan(project);
    expect(result.repositoryProfile).toMatchObject({ primaryEcosystem: 'python', framework: 'Django' });
    expect(result.routes.map((r) => `${r.method} ${r.path}${r.tested ? ' ✓' : ''}`).sort()).toEqual([
      'ALL /shop/export/<kind>/', 'DELETE /shop/<int:pk>/', 'GET /shop/<int:pk>/ ✓', 'GET /shop/items/', 'GET /shop/items/<pk>/', 'POST /shop/pay/ ✓']);
    expect(result.testMappings.find((m) => m.sourceFile === 'shop/views.py')?.coverageStatus).toBe('DIRECTLY_TESTED');
    // An empty __init__.py is not an untested file, and settings or manage.py are not application code
    expect(result.testMappings.map((m) => m.sourceFile).sort()).toEqual(['shop/urls.py', 'shop/views.py', 'site_/urls.py']);
  });
});

describe('Python manifests', () => {
  it('reads names out of every kind of requirement', () => {
    expect(['uvicorn[standard]>=0.30; python_version > "3.8"', 'Flask_SQLAlchemy==3', 'git+https://github.com/a/my.pkg.git@v1#egg=my.pkg', '-e git+https://x.y/z/tool.git'].map(requirementName)).toEqual(['uvicorn', 'flask-sqlalchemy', 'my-pkg', 'tool']);
  });

  it('separates runtime, development, and extra dependencies', async () => {
    const [pep, poetry] = await Promise.all([
      readPythonManifests(fixtureRepo({ 'pyproject.toml': '[project]\nname = "My.App"\ndependencies = ["httpx>=0.27"]\n[project.optional-dependencies]\ntest = ["pytest"]\naws = ["boto3"]\n[dependency-groups]\ndev = ["ruff", {include-group = "x"}]\n' })),
      readPythonManifests(fixtureRepo({ 'pyproject.toml': '[tool.poetry]\nname = "app"\n[tool.poetry.dependencies]\npython = "^3.12"\nPyYAML = "*"\nredis = {version = "5", optional = true}\n[tool.poetry.group.dev.dependencies]\npytest = "*"\n', 'requirements/dev.txt': '-r base.txt\nblack\n', 'requirements/base.txt': 'click\n' })),
    ]);
    expect(pep[0]).toMatchObject({ runtime: new Set(['httpx']), dev: new Set(['pytest', 'ruff']), extras: new Set(['boto3']), names: new Set(['my-app']) });
    expect(poetry[0]).toMatchObject({ runtime: new Set(['pyyaml', 'click']), dev: new Set(['pytest', 'black']), extras: new Set(['redis']) });
  });
});

describe('Python dependencies', () => {
  it('leaves out imports a file can do without', () => {
    expect(requiredImports('import os, numpy as np\nfrom a.b import c\ntry:\n    import ujson\nexcept ImportError:\n    import json\nif TYPE_CHECKING:\n    from x import Y\ndef f():\n    import lazy\n"""\nimport doc\n"""\nimport last\n').map((i) => i.module)).toEqual(['os', 'numpy', 'a', 'last']);
  });

  it('finds undeclared, development-only, and unused packages, by package name', async () => {
    const result = await scan({
      'pyproject.toml': '[project]\nname = "app"\ndependencies = ["fastapi", "Pillow", "leftover-tool"]\n[dependency-groups]\ndev = ["faker", "types-PyYAML"]\n',
      'app/__init__.py': '', 'app/main.py': 'import yaml\nimport PIL\nfrom faker import Faker\nfrom fastapi import FastAPI\nfrom starlette.requests import Request\nfrom app import helpers\nimport tomllib\n', 'app/helpers.py': 'X = 1\n',
      'tests/test_main.py': 'import pytest\nfrom app import main\n\ndef test_x():\n    assert main\n',
    });
    expect(dependencyTitles(result)).toEqual(['`pyyaml` is imported but not declared in pyproject.toml', 'Runtime code imports `faker`, which is only a development dependency', '1 runtime dependency in pyproject.toml appears unused']);
    expect(result.dependencyReport).toMatchObject({ manifests: ['pyproject.toml'], unused: [{ name: 'leftover-tool' }] });
  });

  it('groups packages that only a lockfile explains, and offers one command', async () => {
    const result = await scan({
      'pyproject.toml': '[project]\nname = "app"\ndependencies = ["httpx"]\n', 'uv.lock': '[[package]]\nname = "anyio"\n[[package]]\nname = "certifi"\n[[package]]\nname = "httpx"\n',
      'app.py': 'import anyio\nimport certifi\nimport httpx\nimport mystery_module\n',
    });
    const [found, ...rest] = result.configHealth.issues.filter((i) => i.category === 'dependencies');
    expect(rest).toEqual([]); // nothing proves where mystery_module comes from, so it is not reported
    expect(found).toMatchObject({ severity: 'medium', title: '2 imported packages are only installed because other packages need them', fix: { content: 'uv add anyio certifi' } });
  });

  it('counts what a workspace package brings along, and stays silent about computed lists', async () => {
    const workspace = await scan({
      'core/pyproject.toml': '[project]\nname = "acme-core"\ndependencies = ["requests"]\n', 'core/src/acme_core/__init__.py': 'import requests\n',
      'api/pyproject.toml': '[project]\nname = "acme-api"\ndependencies = ["acme-core"]\n', 'api/src/acme_api/__init__.py': 'import requests\nimport acme_core\n',
    });
    expect(dependencyTitles(workspace)).toEqual([]);
    const computed = await scan({ 'setup.py': 'setup(name="x", install_requires=read("reqs.in"))\n', 'x/__init__.py': 'import requests\n' });
    expect(dependencyTitles(computed)).toEqual([]);
  });
});
