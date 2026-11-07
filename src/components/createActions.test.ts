// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CREATE_ACTIONS, onCreateRequested, requestCreate } from './createActions';

describe('the "+" actions are one list, performed by the Feed', () => {
  let stop = () => {};
  afterEach(() => { stop(); sessionStorage.clear(); });

  it('offers a story, a post and Panfilo\'s journey box, in that order', () => {
    expect(CREATE_ACTIONS.map((a) => a.id)).toEqual(['story', 'post', 'journey']);
  });

  it('a mounted Feed performs the request at once', () => {
    const perform = vi.fn();
    stop = onCreateRequested(perform);
    requestCreate('post');
    expect(perform).toHaveBeenCalledWith('post');
    expect(sessionStorage.getItem('open_create_action')).toBeNull();
  });

  it('a Feed that mounts afterwards picks the request up, once', () => {
    requestCreate('story');
    const perform = vi.fn();
    stop = onCreateRequested(perform);
    expect(perform).toHaveBeenCalledTimes(1);
    expect(perform).toHaveBeenCalledWith('story');
    stop();
    stop = onCreateRequested(perform);
    expect(perform).toHaveBeenCalledTimes(1);
  });

  it('ignores a flag that is not one of the actions', () => {
    sessionStorage.setItem('open_create_action', 'delete-everything');
    const perform = vi.fn();
    stop = onCreateRequested(perform);
    expect(perform).not.toHaveBeenCalled();
  });
});
