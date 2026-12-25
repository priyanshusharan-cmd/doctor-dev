import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { runAnalysisPipeline } from '../../services/pipeline';
import { cleanupFixtures, fixtureRepo } from '../../tests/fixtures';
import type { AnalysisResult } from '../../types';
import { PhpAdapter } from './php';
import { RubyAdapter } from './ruby';
import { blankScript } from './shared';

afterEach(cleanupFixtures);

const scan = (files: Record<string, string>): Promise<AnalysisResult> => runAnalysisPipeline(fixtureRepo(files), { analysisId: 'x', generateTests: true });
const statusOf = (r: AnalysisResult): Record<string, string> => Object.fromEntries(r.testMappings.map((m) => [path.posix.basename(m.sourceFile), m.coverageStatus]));
const routesOf = (r: AnalysisResult): string[] => r.routes.map((x) => `${x.method} ${x.path}${x.tested ? ' ✓' : ''}`);

describe('blankScript', () => {
  it('blanks strings, comments, and heredocs without moving anything', () => {
    const text = "$a = 'class Foo'; # class Bar\n$b = <<<SQL\nclass Baz\nSQL;\n// class Qux\n#[Route('/x')]\n";
    const blanked = blankScript(text, { slashComments: true });
    expect(blanked).toHaveLength(text.length);
    expect(blanked).not.toMatch(/Foo|Bar|Baz|Qux/);
    expect(blanked).toContain('#[Route(');
  });

  it('does not let a stray apostrophe swallow the file', () => {
    expect(blankScript(`x = /['"]/\n${'y = 1\n'.repeat(60)}class Kept\nend\n`)).toContain('class Kept');
  });
});

describe('PHP', () => {
  const laravel = {
    'composer.json': JSON.stringify({ require: { 'laravel/framework': '^12.0' }, 'require-dev': { 'phpunit/phpunit': '^12' } }),
    'package.json': JSON.stringify({ private: true, devDependencies: { vite: '7' } }),
    'package-lock.json': '{}',
    'app/Http/Controllers/UserController.php': "<?php\nnamespace App\\Http\\Controllers;\nuse App\\Services\\Billing;\nclass UserController extends Controller\n{\n    public function index() { return []; }\n    public function show($id) { if ($id > 1 && $id < 9) { return (new Billing)->total(); } return 1; }\n    public function destroy($id) { return null; }\n}\n",
    'app/Services/Billing.php': "<?php\nnamespace App\\Services;\nclass Billing\n{\n    public function total(): int { return 1; }\n    private function secret() {}\n}\n",
    'app/Services/Mailer.php': "<?php\nnamespace App\\Services;\nclass Mailer\n{\n    public function send(string $to) { return true; }\n}\n",
    'routes/api.php': "<?php\nuse App\\Http\\Controllers\\UserController;\nuse Illuminate\\Support\\Facades\\Route;\nRoute::prefix('v1')->name('v1.')->group(function () {\n    Route::apiResource('users', UserController::class);\n    Route::match(['get', 'query'], 'me', [UserController::class, 'show'])->name('me');\n});\n",
    'tests/Feature/UserTest.php': "<?php\nnamespace Tests\\Feature;\nclass UserTest extends TestCase\n{\n    public function test_lists() { $this->getJson('/api/v1/users')->assertOk(); }\n    public function test_shows() { $this->actingAs($u)->get('/api/v1/users/' . $u->id); $this->get(route('v1.me')); }\n}\n",
  };

  it('reads a Laravel project as PHP, not as Node, and links tests through the routes they call', async () => {
    const result = await scan(laravel);
    expect(result.repositoryProfile).toMatchObject({ language: 'php', primaryEcosystem: 'php', packageManager: 'composer', framework: 'Laravel', testFrameworks: ['phpunit'] });
    // The controller has no store() or update(), so those resource routes were never built
    expect(routesOf(result)).toEqual(['GET /api/v1/users ✓', 'GET /api/v1/users/{user} ✓', 'DELETE /api/v1/users/{user}', 'GET /api/v1/me ✓']);
    expect(statusOf(result)).toMatchObject({ 'UserController.php': 'DIRECTLY_TESTED', 'Billing.php': 'INDIRECTLY_TESTED', 'Mailer.php': 'NOT_TESTED' });
    expect(result.configHealth.issues.map((i) => i.title)).not.toContain('No "test" script defined in package.json');
  });

  it('extracts symbols with visibility and complexity', () => {
    const { symbols } = PhpAdapter.analyzeCode(fixtureRepo(laravel), Object.keys(laravel).filter((f) => f.endsWith('.php')));
    expect(symbols.find((s) => s.name === 'UserController.show')).toMatchObject({ kind: 'method', complexity: 3, paramCount: 1, isExported: true });
    expect(symbols.find((s) => s.name === 'Billing.secret')).toMatchObject({ isExported: false });
  });

  it('reads Symfony attributes with their class prefix', () => {
    const file = "<?php\nnamespace App;\n#[Route('/admin', name: 'admin_')]\nfinal class PostController\n{\n    #[Route('/posts/{id}', name: 'post', methods: ['GET', 'DELETE'])]\n    public function show(int $id) {}\n}\n";
    const { routes } = PhpAdapter.analyzeCode(fixtureRepo({ 'src/PostController.php': file }), ['src/PostController.php']);
    expect(routes.map((r) => `${r.method} ${r.path} ${r.name} ${r.handlerName}`)).toEqual(['GET /admin/posts/{id} admin_post show', 'DELETE /admin/posts/{id} admin_post show']);
  });
});

describe('Ruby', () => {
  const rails = {
    Gemfile: "source 'https://rubygems.org'\ngem 'rails', '~> 8.0'\ngem 'rspec-rails'\n",
    '.rspec': '--require spec_helper\n',
    'config/routes.rb': "Rails.application.routes.draw do\n  namespace :api do\n    resources :users, only: %i[index show update] do\n      member do\n        post :ban\n      end\n      resources :posts,\n        only: :create\n    end\n  end\n  get 'about', to: 'pages#about'\n  draw :admin\nend\n",
    'config/routes/admin.rb': "resource :setting, only: :show\n",
    'app/controllers/api/users_controller.rb': "module Api\n  class UsersController < ApplicationController\n    def index\n      Billing::Invoice.new.total if params[:x] && true\n    end\n\n    def show; end\n\n    def update\n    end\n\n    def ban\n    end\n\n    private\n\n    def find_user\n    end\n  end\nend\n",
    'app/models/billing/invoice.rb': "module Billing\n  class Invoice\n    def total = 1\n  end\nend\n",
    'app/models/billing/refund.rb': "module Billing\n  class Refund\n    def issue(amount)\n      amount\n    end\n  end\nend\n",
    'spec/requests/users_spec.rb': "RSpec.describe 'Users' do\n  it 'lists' do\n    get api_users_path\n  end\n  it 'shows' do\n    get \"/api/users/#{user.id}\"\n  end\n  it 'updates' do\n    put api_user_path(user)\n  end\nend\n",
  };

  it('follows routes from request specs to controllers and the constants they use', async () => {
    const result = await scan(rails);
    expect(result.repositoryProfile).toMatchObject({ language: 'ruby', primaryEcosystem: 'ruby', packageManager: 'bundler', framework: 'Rails', testFrameworks: ['rspec'] });
    expect(routesOf(result)).toEqual(['GET /api/users ✓', 'GET /api/users/:id ✓', 'PATCH /api/users/:id ✓', 'POST /api/users/:id/ban', 'POST /api/users/:user_id/posts', 'GET /about', 'GET /setting']);
    expect(statusOf(result)).toMatchObject({ 'users_controller.rb': 'DIRECTLY_TESTED', 'invoice.rb': 'INDIRECTLY_TESTED', 'refund.rb': 'NOT_TESTED' });
    expect(result.testProfile.totalTestCount).toBe(3);
    const refund = result.generatedTests.find((t) => t.targetFile.endsWith('refund.rb'));
    expect(refund).toMatchObject({ filePath: 'spec/models/billing/refund_spec.rb', framework: 'rspec' });
    expect(refund?.content).toContain('RSpec.describe Billing::Refund do');
  });

  it('extracts methods with owner, visibility, and complexity', () => {
    const { symbols } = RubyAdapter.analyzeCode(fixtureRepo(rails), Object.keys(rails).filter((f) => f.endsWith('.rb')));
    expect(symbols.find((s) => s.name === 'Api::UsersController.index')).toMatchObject({ complexity: 3, lineStart: 3, lineEnd: 5, isExported: true });
    expect(symbols.find((s) => s.name === 'Api::UsersController.find_user')).toMatchObject({ isExported: false });
    expect(symbols.find((s) => s.name === 'Billing::Refund.issue')).toMatchObject({ paramCount: 1 });
  });

  it('counts controller tests that call an action by name', async () => {
    const result = await scan({ ...rails, '.rspec': '', 'spec/requests/users_spec.rb': '', 'test/controllers/api/users_controller_test.rb': "class Api::UsersControllerTest < ActionController::TestCase\n  test 'bans' do\n    post :ban, params: { id: 1 }\n  end\nend\n" });
    expect(routesOf(result)).toContain('POST /api/users/:id/ban ✓');
    expect(routesOf(result)).toContain('GET /api/users');
    expect(statusOf(result)['users_controller.rb']).toBe('DIRECTLY_TESTED');
  });
});
