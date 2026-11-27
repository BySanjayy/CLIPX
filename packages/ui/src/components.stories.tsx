import type { Meta, StoryObj } from '@storybook/react-vite';
import { useState } from 'react';
import { Button } from './button';
import { Alert, Field, Input } from './form';
import { Badge, Card, EmptyState, PayoutBadge, Skeleton } from './display';
import {
  Checkbox,
  CursorPagination,
  DataTable,
  Dialog,
  Progress,
  Select,
  SimulatedBadge,
  StatTile,
  Switch,
  Textarea,
} from './controls';
import { Logo } from './logo';

const meta: Meta = { title: 'Design system/Components' };
export default meta;
type Story = StoryObj;

const Row = ({ children }: { children: React.ReactNode }) => (
  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12, alignItems: 'center' }}>{children}</div>
);

/** All button variants and states (MS §8: default, hover, focus, disabled, loading). */
export const Buttons: Story = {
  render: () => (
    <div style={{ display: 'grid', gap: 16 }}>
      <Row>
        <Button>Primary</Button>
        <Button variant="secondary">Secondary</Button>
        <Button variant="dark">Dark</Button>
        <Button variant="ghost">Ghost</Button>
        <Button variant="destructive">Destructive</Button>
        <Button variant="link">Link</Button>
      </Row>
      <Row>
        <Button size="sm">Small</Button>
        <Button size="lg">Large</Button>
        <Button disabled>Disabled</Button>
        <Button loading>Loading</Button>
        <Button size="icon" aria-label="Icon button">
          +
        </Button>
      </Row>
    </div>
  ),
};

export const FormFields: Story = {
  render: () => (
    <div style={{ display: 'grid', gap: 16, maxWidth: 420 }}>
      <Field id="s-email" label="Email" hint="We never share it.">
        {(p) => <Input {...p} type="email" placeholder="you@example.com" />}
      </Field>
      <Field id="s-err" label="Password" error="Use at least 10 characters">
        {(p) => <Input {...p} type="password" />}
      </Field>
      <Field id="s-sel" label="Platform">
        {(p) => (
          <Select {...p}>
            <option>YouTube</option>
            <option>Instagram</option>
          </Select>
        )}
      </Field>
      <Field id="s-ta" label="Message">
        {(p) => <Textarea {...p} />}
      </Field>
      <Checkbox label="I agree to the terms" />
    </div>
  ),
};

export const SwitchControl: Story = {
  render: () => {
    const [on, setOn] = useState(true);
    return <Switch checked={on} onCheckedChange={setOn} label="Email notifications" />;
  },
};

export const StatusAndBadges: Story = {
  render: () => (
    <div style={{ display: 'grid', gap: 16 }}>
      <Row>
        <Badge>Neutral</Badge>
        <Badge tone="success">Approved</Badge>
        <Badge tone="warning">Pending</Badge>
        <Badge tone="danger">Rejected</Badge>
        <Badge tone="info">Info</Badge>
      </Row>
      <Row>
        <PayoutBadge model="cpm" />
        <PayoutBadge model="per_post" />
        <PayoutBadge model="retainer" />
        <PayoutBadge model="pool" />
      </Row>
      <Row>
        <SimulatedBadge />
      </Row>
      <Alert tone="info">Informational message</Alert>
      <Alert tone="danger">Something went wrong</Alert>
    </div>
  ),
};

/** Null values render "Not available yet", never 0 (no fabricated data). */
export const StatTiles: Story = {
  render: () => (
    <div
      style={{
        display: 'grid',
        gap: 12,
        gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))',
      }}
    >
      <StatTile label="Active campaigns" value={3} />
      <StatTile label="Views" value={null} note="Arrives with view tracking" />
      <StatTile label="Spend" value={null} note="Arrives with payments" />
    </div>
  ),
};

export const ProgressAndLoading: Story = {
  render: () => (
    <div style={{ display: 'grid', gap: 16, maxWidth: 420 }}>
      <Progress value={5} max={8} label="Builder progress" />
      <Skeleton className="h-8 w-48" />
    </div>
  ),
};

export const Empty: Story = {
  render: () => <EmptyState title="No campaigns yet" description="Create your first campaign." />,
};

export const Table: Story = {
  render: () => (
    <DataTable
      caption="Example creators"
      rowKey={(r: { id: string }) => r.id}
      columns={[
        {
          key: 'name',
          header: 'Name',
          cell: (r: { id: string; name: string }) => r.name,
          sortable: true,
        },
        { key: 'status', header: 'Status', cell: () => <Badge tone="success">Active</Badge> },
      ]}
      rows={[
        { id: '1', name: 'Example creator A' },
        { id: '2', name: 'Example creator B' },
      ]}
      sort={{ key: 'name', dir: 'asc' }}
      onSort={() => undefined}
    />
  ),
};

export const Pagination: Story = {
  render: () => (
    <CursorPagination
      hasPrevious={false}
      hasNext
      onPrevious={() => undefined}
      onNext={() => undefined}
    />
  ),
};

export const ModalDialog: Story = {
  render: () => {
    const [open, setOpen] = useState(false);
    return (
      <>
        <Button onClick={() => setOpen(true)}>Open dialog</Button>
        <Dialog
          open={open}
          onClose={() => setOpen(false)}
          title="Cancel campaign?"
          description="This cannot be undone."
          footer={
            <>
              <Button variant="secondary" onClick={() => setOpen(false)}>
                Keep
              </Button>
              <Button variant="destructive" onClick={() => setOpen(false)}>
                Cancel campaign
              </Button>
            </>
          }
        />
      </>
    );
  },
};

export const CardAndLogo: Story = {
  render: () => (
    <Card style={{ maxWidth: 360 }}>
      <Logo />
      <p style={{ marginTop: 12 }}>Placeholder wordmark (D-017).</p>
    </Card>
  ),
};
